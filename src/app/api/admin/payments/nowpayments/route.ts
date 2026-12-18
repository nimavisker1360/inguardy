import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  configuration,
  PaymentError,
  provider,
} from "@/server/payments/nowpayments/config";
import { authorize, input, respond } from "@/server/payments/nowpayments/http";
import { recheck } from "@/server/payments/nowpayments/reconciliation";
import {
  lookup,
  paymentId,
  reference,
} from "@/server/payments/nowpayments/client";

function csv(rows: Record<string, unknown>[]) {
  function cell(value: unknown) {
    const text =
      value instanceof Date ? value.toISOString() : String(value ?? "");
    return (
      '"' +
      (/^[\s]*[=+@-]/.test(text) ? "'" : "") +
      text.replaceAll('"', '""') +
      '"'
    );
  }
  return new Response(
    "\uFEFF" +
      [Object.keys(rows[0] ?? {}), ...rows.map((r) => Object.values(r))]
        .map((r) => r.map(cell).join(","))
        .join("\r\n"),
    {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": "attachment; filename=nowpayments.csv",
        "Cache-Control": "private, no-store",
      },
    },
  );
}
export function GET(req: Request) {
  return respond(async () => {
    const actorId = await authorize(req, "adminPayments", 35, true);
    const q = new URL(req.url).searchParams,
      c = configuration();
    const id = q.get("id");
    if (id) {
      const row = await prisma.checkoutAttempt.findFirst({
        where: { id, provider },
        include: {
          events: { take: 100, orderBy: { createdAt: "desc" } },
          order: { include: { subscription: true } },
        },
      });
      if (!row) throw new PaymentError("missing", 404);
      await prisma.checkoutEvent.create({
        data: { actorId, kind: "view", attemptId: id },
      });
      return row;
    }
    const download = q.get("csv") === "1",
      page = Math.min(10000, Math.max(0, parseInt(q.get("page") || "0") || 0));
    const day = (key: string) => {
      const x = q.get(key);
      if (!x) return undefined;
      if (!/^\d{4}-\d\d-\d\d$/.test(x) || !Number.isFinite(Date.parse(x)))
        throw new PaymentError("date");
      return new Date(x + (key === "to" ? "T23:59:59.999Z" : "T00:00:00Z"));
    };
    const contains = (key: string) => ({
      contains: q.get(key)?.slice(0, 150) || "",
      mode: "insensitive" as const,
    });
    const where: Prisma.CheckoutAttemptWhereInput = {
      provider,
      environment: q.get("environment") || c?.environment,
      status: q.get("status") || undefined,
      review: q.has("review") ? { not: null } : undefined,
      createdAt: { gte: day("from"), lte: day("to") },
      payCurrency: q.get("currency")?.toLowerCase() || undefined,
      order: {
        planName: contains("plan"),
        user: {
          email: contains("email"),
          OR: [{ name: contains("user") }, { id: contains("user") }],
        },
      },
    };
    const take = download ? 1000 : 25;
    const data = await prisma.checkoutAttempt.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: take + 1,
      skip: page * 25,
      include: {
        order: { include: { user: { select: { name: true, email: true } } } },
      },
    });
    const rows = data.slice(0, take).map((a) => ({
      id: a.id,
      orderId: a.orderId,
      paymentId: a.providerId,
      customer: a.order.user.name,
      email: a.order.user.email,
      plan: a.order.planName,
      days: a.order.durationDays,
      original: a.order.original.toFixed(2),
      discount: a.order.discount.toFixed(2),
      total: a.order.total.toFixed(2),
      currency: a.order.currency,
      expected: a.expected?.toFixed(),
      paid: a.paid?.toFixed(),
      coin: a.payCurrency,
      network: a.network,
      provider: a.provider,
      environment: a.environment,
      status: a.status,
      review: a.review,
      created: a.createdAt,
      completion: a.order.fulfilledBy === a.id ? a.order.fulfilledAt : null,
      transaction: a.txHash,
    }));
    if (download) {
      await prisma.checkoutEvent.create({
        data: { actorId, kind: "export", detail: String(rows.length) },
      });
      return csv(rows);
    }
    const [groups, review, revenue] = await Promise.all([
      prisma.checkoutAttempt.groupBy({ by: ["status"], where, _count: true }),
      prisma.checkoutAttempt.count({
        where: { ...where, review: { not: null } },
      }),
      prisma.checkoutOrder.groupBy({
        by: ["currency"],
        where: { winner: { AND: [where, { status: "finished" }] } },
        _sum: { total: true },
        _count: true,
      }),
    ]);
    return {
      rows,
      more: data.length > take,
      groups,
      review,
      revenue,
      enabled: !!c?.enabled,
      environment: c?.environment,
    };
  });
}
export function POST(req: Request) {
  return respond(async () => {
    const actorId = await authorize(req, "adminRecheck", 10, true);
    const args = z
      .object({
        id: z.string().max(100),
        action: z.enum(["review", "recheck"]),
        providerId: z
          .string()
          .regex(/^\d{1,64}$/)
          .optional(),
      })
      .strict()
      .safeParse(await input(req));
    if (!args.success) throw new PaymentError("input");
    const { id, action, providerId } = args.data;
    const a = await prisma.checkoutAttempt.findFirst({
      where: { id, provider },
    });
    if (!a) throw new PaymentError("missing", 404);
    await prisma.checkoutEvent.create({
      data: {
        actorId,
        attemptId: id,
        kind: "admin_" + action,
        detail: providerId,
      },
    });
    if (action === "review") return { recorded: true };
    const c = configuration();
    if (!c || a.environment !== c.environment)
      throw new PaymentError("disabled", 409);
    // An ambiguous create can only be linked using a merchant ID that the API maps to this exact attempt.
    if (providerId && !a.providerId) {
      const p = await lookup(c, providerId);
      if (paymentId(p.payment_id) !== providerId || p.order_id !== reference(a))
        throw new PaymentError("identity", 409);
      await prisma.checkoutAttempt.updateMany({
        where: { id, providerId: null, status: "uncertain" },
        data: { providerId, nextCheck: new Date() },
      });
    }
    return { checked: await recheck(id, true) };
  });
}
