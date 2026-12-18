import prisma from "@/lib/prisma";
import { automated } from "@/server/payments/whop-sandbox/testing";
import { chains, adjustments, suite, scenarios } from "@/lib/sandbox-scenarios";
import {
  handleFor,
  personalSandbox,
} from "@/server/payments/whop-sandbox/personal";
import { manual } from "@/server/payments/whop-sandbox/manual";
import { z } from "zod";
import { quotes } from "@/server/payments/whop-sandbox/quotes";
import { authorize, input, respond } from "@/server/payments/nowpayments/http";
import { PaymentError } from "@/server/payments/nowpayments/config";
import {
  SandboxError,
  configuration,
  checkConnection,
  createSession,
  message,
} from "@/server/payments/whop-sandbox/api";
import { database } from "@/server/payments/whop-sandbox/store";

export const runtime = "nodejs";
export function GET(req: Request) {
  return respond(async () => {
    await authorize(req, "sandboxRead", 80, true);
    if (!configuration()) return { ready: false };
    const db = database();
    const handles = new Set(db.profiles().map((p) => p.handle));
    const testers = (
      await prisma.user.findMany({
        where: { loginDeletedAt: null },
        select: { id: true, email: true },
        orderBy: { email: "asc" },
      })
    ).filter((u) => handles.has(handleFor(u.id)));
    const selected =
      testers.find(
        (t) => t.id === new URL(req.url).searchParams.get("tester"),
      ) ?? testers[0];
    const owner = selected && personalSandbox(selected.id);
    const center = owner ? db.center(handleFor(selected.id), owner) : null;
    const active = center?.term;
    const plan = active
      ? await prisma.plan.findUnique({
          where: { slug: active.tier + "_" + active.days + "D" },
        })
      : null;
    return {
      ready: true,
      testers,
      selected: selected?.id,
      center,
      access: plan
        ? [
            "Journal",
            "Playbook",
            "Checklist",
            "Risk Guardian",
            "Psychology Review",
            "Tilt Check",
            ...(plan.aiAnalysis ? ["AI Coach · Mock"] : []),
            "Foundations M1",
            ...(plan.tier === "FULL_PATH"
              ? [
                  "Specialized courses",
                  "Quizzes",
                  "Personalized path",
                  "Certificate · requirements apply",
                ]
              : []),
          ]
        : [],
      plans: (await quotes()).map(({ slug, days, tier, price }) => ({
        slug,
        days,
        tier,
        price,
      })),
      ...database().history(),
    };
  });
}
const userId = z.string().min(1).max(150);
const schema = z.union([
  z.strictObject({
    action: z.literal("automation"),
    userId,
    name: z.enum(suite).optional(),
  }),
  z.strictObject({ action: z.literal("tester"), userId, enabled: z.boolean() }),
  z.strictObject({
    action: z.literal("clock"),
    userId,
    days: z.union([
      z.literal(1),
      z.literal(7),
      z.literal(30),
      z.literal("expire"),
      z.literal("reset"),
    ]),
  }),
  z.strictObject({
    action: z.literal("reset"),
    userId,
    confirm: z.literal(true),
  }),
  z.strictObject({
    action: z.literal("simulate"),
    userId,
    slug: z.string().max(40),
    scenario: z.enum([...scenarios, ...adjustments, ...chains]),
    estimate: z.boolean().optional(),
    payment: z.string().min(1).max(170).optional(),
  }),
  z.strictObject({
    action: z.literal("hosted"),
    userId,
    slug: z.string().max(40),
  }),
  z.strictObject({ action: z.literal("test") }),
  z.strictObject({ action: z.literal("checkout"), slug: z.string().max(40) }),
]);
export function POST(req: Request) {
  return respond(async () => {
    const actor = await authorize(req, "sandboxWrite", 55, true);
    if (!configuration()) throw new PaymentError("Sandbox unavailable", 503);
    const parsed = schema.safeParse(await input(req));
    if (!parsed.success) throw new PaymentError("Invalid action");
    const data = parsed.data,
      db = database(),
      plans = await quotes();
    try {
      if ("userId" in data) {
        const user = await prisma.user.findFirst({
          where: { id: data.userId, loginDeletedAt: null },
          select: { id: true },
        });
        if (!user) throw new PaymentError("User unavailable", 404);
        if (data.action === "tester") {
          db.enable(handleFor(user.id), data.enabled, actor);
          return { ok: true };
        }
        const owner = personalSandbox(user.id);
        if (!owner) throw new PaymentError("Inactive tester", 409);
        if (data.action === "automation")
          return { reports: automated(plans, data.name) };
        if (data.action === "reset") db.reset(owner, actor);
        if (data.action === "clock") db.advance(owner, actor, data.days);
        if (data.action === "simulate") {
          try {
            return manual(db, owner, actor, plans, data);
          } catch (e) {
            if (e instanceof SandboxError)
              throw new PaymentError(e.message, 400);
            if (e instanceof Error && e.message === "checkout_busy")
              throw new PaymentError("Close the open checkout first", 409);
            throw e;
          }
        }
        if (data.action === "hosted") {
          const q = plans.find((p) => p.slug === data.slug);
          if (!q) throw new PaymentError("Unknown plan");
          const b = db.reserve(owner, q);
          if (b.session)
            return {
              url: "https://sandbox.whop.com/checkout/" + b.session + "/",
            };
          try {
            const c = await createSession(q, "personal", b);
            db.complete(owner, q, c, b.credit);
            db.record(owner, actor, "Whop Sandbox checkout");
            return { url: c.url };
          } catch (e) {
            db.state(owner, b.id, "failed");
            throw e;
          }
        }
        return { ok: true };
      }
      if (data.action === "test") {
        await checkConnection(plans);
        db.report("API", "Connected · 8 plans verified");
        return { ok: true };
      }
      const q = plans.find((o) => o.slug === data.slug);
      if (!q) throw new PaymentError("Invalid plan");
      const c = await createSession(q);
      db.launch(q, c);
      db.report("Checkout", "Session created");
      return { url: c.url };
    } catch (e) {
      if (e instanceof PaymentError) throw e;
      db.report(data.action === "test" ? "API" : "Checkout", message(e));
      throw new PaymentError(message(e), 503);
    }
  });
}
