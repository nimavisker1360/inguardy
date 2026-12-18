import { createHmac } from "node:crypto";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { authorize } from "@/server/payments/nowpayments/http";
import { registry } from "@/server/payments/whop-sandbox/store";
import { handleFor } from "@/server/payments/whop-sandbox/personal";
import { latest } from "@/server/entitlements";
import {
  diff,
  effective,
  scopes,
  matrixSchema,
  type Scope,
  type Matrix,
  type Version,
} from "@/lib/entitlements";
import { authErrorResponse } from "@/lib/server-auth";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
function fail(e: unknown) {
  const code = (e as { status?: number })?.status;
  return (
    authErrorResponse(e) ??
    reply(
      { error: "Request not accepted" },
      code && code >= 400 && code < 500 ? code : 503,
    )
  );
}
async function history(scope: Scope) {
  const rows = await prisma.$queryRaw<
    Omit<Version, "policy">[]
  >`SELECT scope, revision,reason, actor, "createdAt","restoredFrom" FROM "EntitlementRevision" WHERE scope=${scope} ORDER BY revision DESC`;
  return rows;
}
export async function GET(req: Request) {
  try {
    await authorize(req, "rightsRead", 100, true);
    const q = new URL(req.url).searchParams;
    const scope = z.enum(scopes).parse(q.get("scope"));
    const revision = q.has("revision")
      ? z.coerce.number().int().nonnegative().parse(q.get("revision"))
      : undefined;
    const v = await latest(scope, prisma, revision);
    return reply({ ...v, history: await history(scope) });
  } catch (e) {
    return fail(e);
  }
}
const payload = z
  .strictObject({
    scope: z.enum(scopes),
    action: z.enum(["preview", "publish"]),
    base: z.number().int().positive(),
    restore: z.number().int().positive().optional(),
    policy: matrixSchema.optional(),
    reason: z.string().trim().min(4).max(240),
    ticket: z.string().max(80).optional(),
    confirmation: z.enum(scopes).optional(),
  })
  .refine((x) => Boolean(x.restore) !== Boolean(x.policy));
async function impact(scope: Scope, changed: Set<string>) {
  const db = registry();
  const profiles = db?.profiles() ?? [];
  let now = 0,
    protectedTerms = 0;
  const testers = new Set(profiles.map((p) => p.handle));
  if (scope === "sandbox") {
    for (const p of profiles) {
      const term = db!.current(p.owner);
      if (term) {
        if (changed.has(term.tier + "_" + term.days + "D")) protectedTerms++;
      } else if (changed.has("FREE")) now++;
    }
    return { now, protectedTerms, orders: null };
  }
  const users = await prisma.$queryRaw<{ id: string; slug: string | null }[]>`
 SELECT u.id, a.slug FROM "User" u LEFT JOIN LATERAL (
 SELECT p.slug FROM "Subscription" s JOIN "Plan" p ON p.id=s."planId"
 WHERE s."userId"=u.id AND ((s.status IN ('MANUAL','ACTIVE') AND NOT p."isTrial") OR (s.status='TRIAL' AND p."isTrial")) AND s."startedAt"<=now() AND s."expiresAt">now()
 AND NOT p."isFree" ORDER BY p."isTrial",s."expiresAt" DESC LIMIT 1
 ) a ON true WHERE u."loginDeletedAt" IS NULL AND u.role::text<>'ADMIN' AND NOT (lower(u.email)=ANY(${(process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase())}::text[]))`;
  for (const u of users)
    if (!testers.has(handleFor(u.id)) && changed.has(u.slug ?? "FREE")) {
      if (u.slug) protectedTerms++;
      else now++;
    }
  const orders = await prisma.checkoutOrder.count({
    where: {
      fulfilledAt: null,
      plan: { slug: { in: [...changed] } },
      attempts: {
        some: {
          status: {
            in: [
              "pending",
              "creating",
              "processing",
              "confirming",
              "waiting",
              "partially_paid",
              "confirmed",
              "sending",
            ],
          },
        },
      },
    },
  });
  return { now, protectedTerms, orders };
}
function normalize(m: Matrix) {
  return Object.fromEntries(
    Object.entries(m).map(([k, r]) => [k, effective(r)]),
  );
}
export async function POST(req: Request) {
  try {
    const actor = await authorize(req, "rightsWrite", 30, true);
    if (
      !req.headers.get("content-type")?.includes("application/json") ||
      Number(req.headers.get("content-length")) > 95000
    )
      return reply({ error: "Invalid request" }, 400);
    const parsed = payload.safeParse(await req.json().catch(() => null));
    if (!parsed.success)
      return reply({ error: "Invalid feature, mode or quota." }, 400);
    const {
      action,
      base,
      scope,
      reason,
      policy,
      restore,
      ticket,
      confirmation,
    } = parsed.data;
    const before = await latest(scope);
    if (before.revision !== base)
      return reply(
        { error: "The matrix changed. Reload before publishing." },
        409,
      );
    const next = matrixSchema.parse(
      policy ?? (await latest(scope, prisma, restore)).policy,
    );
    const changes = diff(before.policy, next);
    if (!changes.length) return reply({ error: "No changes to publish." }, 400);
    const decisions = diff(normalize(before.policy), normalize(next));
    const affected = await impact(
      scope,
      new Set(decisions.map((d) => d.column)),
    );
    const secret = process.env.BETTER_AUTH_SECRET;
    if (!secret) throw Error("Signing unavailable");
    const signature = createHmac("sha256", secret)
      .update(
        JSON.stringify([
          actor,
          scope,
          base,
          restore,
          changes,
          affected,
          reason,
        ]),
      )
      .digest("hex");
    if (action === "preview")
      return reply({ changes, decisions, affected, ticket: signature });
    if (signature !== ticket || confirmation !== scope)
      return reply(
        { error: "Preview these exact changes and confirm the environment." },
        409,
      );
    const revision = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1904756231, ${scope === "production" ? 10 : 11}::int)`;
      if ((await latest(scope, tx)).revision !== base) return null;
      await tx.$executeRaw`INSERT INTO "EntitlementRevision"(scope,revision,policy,actor,reason,"restoredFrom")
 VALUES (${scope},${base + 1},${JSON.stringify(next)}::jsonb,${actor},${reason},${restore ?? null})`;
      return base + 1;
    });
    return revision
      ? reply({ revision })
      : reply({ error: "Stale version. Reload." }, 409);
  } catch (e) {
    return fail(e);
  }
}
