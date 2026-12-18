import { AsyncLocalStorage } from "node:async_hooks";
import type { Language } from "./classifier";
import { chatText } from "./journal-language";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { registry } from "@/server/payments/whop-sandbox/store";
import { price, tariff, type Action, costConfig, type CostPolicy, type Tokens } from "@/lib/ai-cost";
type Tx = Prisma.TransactionClient;
export type Meter = {
  sandboxOwner?: string | null;
  tasks?: import("./classifier").Task[];
  band?:import("@/lib/ai-cost").Band;
  quotedCredits?: number;
  key: string;
  model: string;
  hold: number | null;
  temporary: boolean;
  input?: number;
  output?: number;
  images?: number;
};
type ActionScope = {
  sandboxOwner?: string | null;
  language?: Language;
  approvedCredits?:number;
  requireQuote?:boolean;
  quote?:{credits:number;model:string};
  shadow?:ReturnType<typeof import("./router").shadowRecord>;
  started?:number;
  afterSettlement?:()=>Promise<void>;
  key?: string;
  route?: string;
  original?: Request;
  id?: string;
  delivered?: boolean;
  invalid?: boolean;
  blocked?: string;
};
const globalStore = globalThis as typeof globalThis & {
  inguardyAiScope?: AsyncLocalStorage<ActionScope>;
};
const storage = (globalStore.inguardyAiScope ??=
  new AsyncLocalStorage<ActionScope>());
export const action = () => storage.getStore();
export function invalidResult() {
  const a = action();
  if (a) a.invalid = true;
}
export async function requestKey(feature: string) {
  const a = action();
  // Fingerprint the incoming action before volatile account or market data is added.
  const hash = createHash("sha256");
  const reader = a?.original?.body?.getReader();
  if (reader) {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      hash.update(part.value);
    }
  }
  return {
    key: createHash("sha256")
      .update(
        JSON.stringify([
          a?.route,
          feature,
          !!a?.key,
          a?.key || hash.digest("hex"),
        ]),
      )
      .digest("hex"),
    temporary: !a?.key,
  };
}
export async function settings(tx: Tx = prisma) {
  const [p] = await tx.$queryRaw<
    CostPolicy[]
  >`SELECT * FROM "AiCostPolicy" ORDER BY revision DESC LIMIT 1`;
  return { ...p, config: costConfig.parse(p.config) };
}
export async function priceBook(
  tx: Tx,
  sku: string,
  subscriptionId: string | undefined,
  current: CostPolicy,
) {
  if (!subscriptionId || subscriptionId.startsWith("sandbox.")) return current;
  // Bind paid weights to purchase, including orders fulfilled under a newer version.
  const [p] = await tx.$queryRaw<
    CostPolicy[]
  >`SELECT p.* FROM "AiCostPolicy" p JOIN "Subscription" s ON s.id=${subscriptionId}
 LEFT JOIN "CheckoutOrder" o ON o."subscriptionId"=s.id AND o."userId"=s."userId"
 WHERE p.revision=1 OR p."createdAt" <= (coalesce(o."createdAt",s."createdAt") AT TIME ZONE 'UTC') ORDER BY p.revision DESC LIMIT 1`;
  if (!p) throw Error("Missing price book " + sku);
  return p;
}
export async function budgetLock(tx: Tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1904756232)`;
}
export async function totals(tx: Tx, w: { dayStart: Date; monthStart: Date }, userId?: string, feature?: string) {
  const [row] = await tx.$queryRaw<
    {
      today: number;
      month: number;
      heldDay: number;
      heldMonth: number;
      unknown: number;
      failed: number;
      requests: number;
    }[]
  >`
 WITH items AS (SELECT *,CASE WHEN "estimatedUsd" IS NULL THEN coalesce("holdUsd",0) ELSE 0 END held FROM "AiUsageEvent" WHERE "createdAt">=${w.monthStart}
 AND (${userId ?? null}::text IS NULL OR "userId"=${userId ?? null}) AND (${feature ?? null}::text IS NULL OR feature=${feature ?? null}))
 SELECT coalesce(sum("estimatedUsd") FILTER(WHERE "createdAt">=${w.dayStart}),0)::float8 today,
 coalesce(sum("estimatedUsd"),0)::float8 "month",
 coalesce(sum(held) FILTER(WHERE "createdAt">=${w.dayStart}),0)::float8 "heldDay",coalesce(sum(held),0)::float8 "heldMonth",
 count(*) FILTER(WHERE "estimatedUsd" IS NULL AND status<>'PENDING')::int "unknown",
 count(*) FILTER(WHERE status='FAILED')::int failed,count(*)::int requests FROM items`;
  return row;
}
// The operation key correlates attempts without exposing user content to the dashboard.
export function modelUsage(monthStart: Date) {
  return prisma.$queryRaw<{model:string; credits:number; failed:number; fallbacks:number}[]>`SELECT provider,coalesce(model,'Unreported') model,count(*)::int n,
        coalesce(sum("creditCost") FILTER (WHERE status='SUCCESS'),0)::int credits,
        count(*) FILTER (WHERE status='FAILED')::int failed,
        count(*) FILTER (WHERE status='SUCCESS' AND "operationKey" IS NOT NULL AND EXISTS (
          SELECT 1 FROM "AiUsageEvent" prior WHERE prior."userId"=e."userId" AND prior.feature=e.feature
          AND prior."operationKey"=e."operationKey" AND prior.status='FAILED' AND prior.model<>e.model
          AND prior."createdAt" BETWEEN e."createdAt"-interval '10 minutes' AND e."createdAt"
        ))::int fallbacks,
        sum(input)::float8 input,sum(cached)::float8 cached,sum(output)::float8 output,
        sum(coalesce("write30",0)+coalesce("write12",0))::float8 writes,sum("estimatedUsd")::float8 cost
        FROM "AiUsageEvent" e WHERE "createdAt">=${monthStart} GROUP BY 1,2 ORDER BY cost DESC NULLS LAST`;
}
export class Blocked extends Error {}
export async function admit(
  tx: Tx,
  w: { dayStart: Date; monthStart: Date },
  cfg: CostPolicy["config"],
  meter: Meter,
  userId: string,
  feature: string,
) {
  if (cfg.paused || process.env.AI_KILL_SWITCH === "1") throw new Blocked("paused");
  const models=cfg.allowedModels?.[feature as Action];
  if (models && !models.some(m=>m===meter.model)) throw new Blocked("unavailable");
  if (!tariff(meter.model) || meter.hold == null || !Number.isFinite(meter.hold) || meter.hold <= 0)
    throw new Blocked("unpriced");
  for(const [value,limit] of [[meter.input,cfg.maxInput],[meter.output,cfg.maxOutput],[meter.images ?? 0,cfg.maxImages]] as const) {
    if(limit != null && (value == null || !Number.isSafeInteger(value) || value < 0 || value > limit))
      throw new Blocked("request-size");
  }
  if(cfg.concurrent != null || cfg.perUserConcurrent != null) {
    const [active] = await tx.$queryRaw<{total:number;mine:number}[]>`SELECT count(*)::int total,
      count(*) FILTER(WHERE "userId"=${userId})::int mine FROM "AiUsageEvent" WHERE status='PENDING'`;
    if((cfg.concurrent!=null && active.total>=cfg.concurrent) ||
       (cfg.perUserConcurrent!=null && active.mine>=cfg.perUserConcurrent)) throw new Blocked("concurrent");
  }
  const caps=cfg.featureBudgets?.[feature as Action];
  if(caps && (caps.dayUsd!=null || caps.monthUsd!=null)){
    const t=await totals(tx,w,undefined,feature);
    if((caps.dayUsd!=null && t.today+t.heldDay+meter.hold>caps.dayUsd) ||
       (caps.monthUsd!=null && t.month+t.heldMonth+meter.hold>caps.monthUsd)) throw new Blocked("feature-budget");
  }
  if (meter.temporary)
    await tx.$executeRaw`UPDATE "AiUsageEvent" SET "operationKey"=NULL WHERE "userId"=${userId} AND feature=${feature} AND "operationKey"=${meter.key} AND status='SUCCESS' AND "finishedAt"<clock_timestamp()-interval '10 minutes'`;
  const [duplicate] = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "AiUsageEvent" WHERE "userId"=${userId} AND feature=${feature} AND "operationKey"=${meter.key} AND status IN ('PENDING','SUCCESS') LIMIT 1`;
  if (duplicate) throw new Blocked("duplicate");
  if (cfg.expensiveDaily !== null && cfg.expensive.some((f) => f === feature)) {
    const [row] = await tx.$queryRaw<
      { n: number }[]
    >`SELECT count(*)::int n FROM "AiUsageEvent" WHERE "userId"=${userId} AND feature=ANY(${cfg.expensive}::text[]) AND "createdAt">=${w.dayStart} AND status IN ('PENDING','SUCCESS') AND "creditCost">0`;
    if (row.n >= cfg.expensiveDaily) throw new Blocked("expensive");
  }
  if (cfg.userDayUsd != null || cfg.userMonthUsd != null) {
    const u = await totals(tx, w, userId);
    if (meter.hold === null ||
      (cfg.userDayUsd != null && u.today + u.heldDay + meter.hold > cfg.userDayUsd) ||
      (cfg.userMonthUsd != null && u.month + u.heldMonth + meter.hold > cfg.userMonthUsd))
      throw new Blocked("user-budget");
  }
  if (cfg.dayUsd === null && cfg.monthUsd === null) return;
  const t = await totals(tx, w);
  if (
    meter.hold === null ||
    (cfg.dayUsd !== null && t.today + t.heldDay + meter.hold > cfg.dayUsd) ||
    (cfg.monthUsd !== null && t.month + t.heldMonth + meter.hold > cfg.monthUsd)
  )
    throw new Blocked("budget");
}
export async function evidence(
  id: string,
  model: string,
  status: string,
  http: number | null,
  u?: Tokens,
  cost?: number | null,
) {
  await prisma.$executeRaw`UPDATE "AiUsageEvent" SET model=${model},"providerStatus"=${status},"httpStatus"=${http}::int,
 input=${u?.input ?? null}::int,cached=${u?.cached ?? null}::int,output=${u?.output ?? null}::int,
 "write30"=${u?.write30 ?? null}::int,"write12"=${u?.write12 ?? null}::int,"reasoningTokens"=${u?.reasoningTokens ?? null}::int,
 "estimatedUsd"=${cost ?? null}::numeric,"ratedAt"=CASE WHEN ${cost != null} THEN now() ELSE NULL END WHERE id=${id} AND status='PENDING'`;
}
export async function settle(tx: Tx, id: string, ok: boolean) {
  if (id.startsWith("sandbox.")) {
    registry()?.finishMock(id.slice(8), ok);
    return;
  }
  await tx.$executeRaw`UPDATE "AiUsageEvent" SET status=${ok ? "SUCCESS" : "FAILED"},"finishedAt"=clock_timestamp() WHERE id=${id} AND status='PENDING'`;
}
export async function finishScope(
  a: ActionScope,
  ok: boolean,
  tx: Tx = prisma,
) {
  if (!a.id) return;
  const latency=a.started==null?null:Math.round(performance.now()-a.started);
  await settle(tx,a.id,!!(ok && a.delivered && !a.invalid));
  if(!a.shadow)return;
  // Telemetry is best effort and outside the billing transaction. A failed insert
  // must never roll back a settlement or trigger another request.
  const log=a.shadow;
  const id=a.id;
  const report=async()=>{
    const event=await prisma.aiUsageEvent.findUnique({where:{id},select:{
      estimatedUsd:true,status:true,creditCost:true,policyRevision:true,input:true,cached:true,output:true,write30:true,write12:true
    }});
    if(!event||event.status==="PENDING")return;
    const actualLegacyCostUsd=event.estimatedUsd==null?null:Number(event.estimatedUsd);
    const estimatedRouterCostUsd=log.hypotheticalModel==="LOCAL"?0:
      !log.hypotheticalModel||event.input==null||event.output==null||event.cached==null?null:
      price(log.hypotheticalModel,{input:event.input,cached:event.cached,output:event.output,
        write30:event.write30??0,write12:event.write12??0});
    const estimatedSavingsUsd=actualLegacyCostUsd==null||estimatedRouterCostUsd==null?null:actualLegacyCostUsd-estimatedRouterCostUsd;
    const data={...log,creditPolicyRevision:event.policyRevision,actualLegacyCostUsd,estimatedRouterCostUsd,estimatedSavingsUsd,
      estimatedSavingsPercentage:estimatedSavingsUsd!=null&&actualLegacyCostUsd?100*estimatedSavingsUsd/actualLegacyCostUsd:null,
      actualResponseLatencyMs:latency,estimatedCredits:log.hypotheticalModel?log.hypotheticalCredits:null,
      actualCredits:event.status==="SUCCESS"?event.creditCost:0,status:event.status};
    console.info(data);
    await prisma.$executeRaw`INSERT INTO "AiRouterShadow"(report) VALUES (${JSON.stringify(data)}::jsonb)`;
  };
  if(tx===prisma)await report().catch(()=>{});
  else a.afterSettlement=report;
}
export async function closeExpired(tx: Tx) {
  await tx.$executeRaw`UPDATE "AiUsageEvent" SET status='FAILED',"finishedAt"=clock_timestamp(),"providerStatus"=coalesce("providerStatus",'interrupted') WHERE status='PENDING' AND "policyRevision" IS NOT NULL AND "createdAt"<clock_timestamp()-interval '10 minutes'`;
}
export async function billedRequest(
  req: Request,
  run: () => Promise<Response>,
) {
  const key = req.headers.get("Idempotency-Key")?.trim();
  if (key && !/^[a-zA-Z0-9_.:-]{1,160}$/.test(key))
    return Response.json(
      { error: "Invalid operation identifier" },
      { status: 400 },
    );
  const scope: ActionScope = {
    key,
    route: new URL(req.url).pathname,
    original: key ? undefined : req.clone(),
  };
  return storage.run(scope, async () => {
    let ok = false;
    try {
      const r = await run();
      if(scope.quote)return Response.json(scope.quote,{status:428,headers:{"Cache-Control":"no-store"}});
      if (scope.blocked)
        return Response.json(
          {
            error:
              scope.language ? chatText(scope.language,
                scope.blocked === "duplicate" ? "duplicate" :
                scope.blocked === "credits" ? "limit" :
                scope.blocked === "paused" ? "unavailable" : "blocked") :
              scope.blocked === "duplicate"
                ? "Already submitted. Check your AI usage."
                : scope.blocked === "subscription" ? "This AI action is unavailable on your plan."
                : scope.blocked === "paused" ? "Paid AI is paused." : scope.blocked === "unpriced" ? "No verified price for this request." : "AI budget or request limit reached.",
            code: scope.blocked,
          },
          {
            status: scope.blocked === "duplicate" ? 409 : scope.blocked === "subscription" ? 403 : 429,
            headers: { "Cache-Control": "no-store" },
          },
        );
      ok = r.ok && !req.signal.aborted;
      return r;
    } finally {
      if (scope.original && !scope.original.bodyUsed)
        void scope.original.body?.cancel().catch(() => {});
      await finishScope(scope, ok);
    }
  });
}
export function billedJob<T>(id: string, run: (a: ActionScope) => Promise<T>) {
  const a: ActionScope = { key: "job:" + id };
  return storage.run(a, async () => {
    try { return await run(a); }
    finally {await a.afterSettlement?.().catch(()=>{});}
  });
}
export function newEventId() {
  return randomUUID();
}
