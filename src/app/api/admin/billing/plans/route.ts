import { z } from "zod";
import prisma from "@/lib/prisma";
import { authorize, respond } from "@/server/payments/nowpayments/http";
import { syncCatalog, syncOne } from "@/server/payments/whop/catalog";
import { aiRules } from "@/server/ai/feature-rules";
import { whopEnabled } from "@/lib/billing";
const update = z.strictObject({
  id: z.string(),
  name: z.string().trim().min(1).max(80),
  price: z.number().positive().max(999999).multipleOf(0.01),
  displayOrder: z.number().int().min(0).max(10000),
  popular: z.boolean(),
  isActive: z.boolean(),
  advancedAnalytics: z.boolean(),
  exportEnabled: z.boolean(),
  aiAnalysis: z.boolean(),
  aiUnlimited: z.boolean(),
  aiRules,
  updatedAt: z.iso.datetime(),
});
export function GET(req: Request) {
  return respond(async () => {
    await authorize(req, "whopAdmin", 100, true);
    const plans = await prisma.plan.findMany({
      where: { tier: { not: null } },
      orderBy: [{ tier: "asc" }, { durationDays: "asc" }],
    });
    return { enabled: whopEnabled(), plans };
  });
}
export function POST(req: Request) {
  return respond(async () => {
    const actorId = await authorize(req, "whopAdminEdit", 15, true);
    const body = await req.json();
    if (z.strictObject({ sync: z.literal(true) }).safeParse(body).success)
      return { count: await syncCatalog() };
    const parsed = update.safeParse(body);
    if (!parsed.success) return new Response(null, { status: 400 });
    // Entitlement fields are owned by the versioned matrix, never by the offer editor.
    const { price, id, updatedAt,name,displayOrder,popular,isActive } = parsed.data;
    const data={name,displayOrder,popular,isActive}
    const changed = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1904756231)`;
      const plan = await tx.plan.update({
        where: { id, tier: { not: null }, updatedAt },
        data: { ...data, priceUSDT: price, syncError: "Sync required" },
      });
      await tx.checkoutEvent.create({
        data: { actorId, kind: "whop.plan.changed", detail: plan.slug },
      });
      return plan;
    });
    return { verified: await syncOne(changed) };
  });
}
