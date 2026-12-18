import { prisma } from "@/lib/prisma";
import { getConfiguredSiteUrl } from "@/lib/deployment-url";
import { getActiveSubscription } from "@/lib/active-subscription";
import {
  authErrorResponse,
  requireAdmin,
  requireUser,
} from "@/lib/server-auth";
import { PaymentError, provider, configuration } from "./config";
import { readBody } from "./webhook";
import type { Attempt } from "./verification";
import type { Subscription } from "@prisma/client";

const limits = new Map<string, { until: number; count: number }>();
export async function authorize(
  req: Request,
  scope: string,
  max: number,
  admin = false,
) {
  const user = admin ? await requireAdmin() : await requireUser();
  if (
    req.method === "POST" &&
    req.headers.get("origin") !== new URL(getConfiguredSiteUrl()).origin
  )
    throw new PaymentError("origin", 403);
  const now = Date.now(),
    key = scope + user.id;
  if (limits.size > 5000)
    for (const [k, v] of limits) if (v.until <= now) limits.delete(k);
  let current = limits.get(key);
  if (!current || current.until <= now) {
    current = { until: now + 60000, count: 0 };
    limits.set(key, current);
  }
  if (++current.count > max) throw new PaymentError("rate_limit", 429);
  return user.id;
}
export async function input(req: Request) {
  try {
    return JSON.parse(await readBody(req, 4096)) as unknown;
  } catch {
    throw new PaymentError("invalid_json");
  }
}
export async function respond(work: () => Promise<unknown>) {
  try {
    const data = await work();
    return data instanceof Response
      ? data
      : Response.json(data, {
          headers: { "cache-control": "private, no-store" },
        });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return auth;
    const known = err instanceof PaymentError;
    return Response.json(
      { error: known ? err.code : "unavailable" },
      { status: known ? err.status : 503 },
    );
  }
}
export function safe(
  a: Attempt & { order: { subscription: Subscription | null } },
) {
  const o = a.order;
  const closed = a.expiresAt && a.expiresAt.getTime() <= Date.now();
  const status =
    a.review && a.status !== "refunded" && a.status !== "finished"
      ? "review"
      : a.status === "waiting" && closed
        ? "checking"
        : a.status;
  return {
    id: a.id,
    orderId: a.orderId,
    provider: a.provider,
    planId: o.planId,
    name: o.planName,
    days: o.durationDays,
    original: o.original.toFixed(2),
    discount: o.discount.toFixed(2),
    total: o.total.toFixed(2),
    expected: a.expected?.toFixed(),
    paid: a.paid?.toFixed(),
    network: a.network,
    status,
    address:
      status === "waiting" &&
      a.expected &&
      configuration()?.environment === a.environment
        ? a.address
        : null,
    createdAt: a.createdAt,
    expiresAt: a.expiresAt,
    serverTime: new Date(),
    txHash: a.txHash,
    activatedAt: o.fulfilledBy === a.id ? o.fulfilledAt : null,
    until: o.fulfilledBy === a.id ? o.subscription?.expiresAt : null,
  };
}
const include = { order: { include: { subscription: true } } } as const;
export async function owned(
  userId: string,
  where: { id?: string; orderId?: string },
) {
  const a = await prisma.checkoutAttempt.findFirst({
    where: { ...where, provider, order: { userId } },
    include,
    orderBy: { createdAt: "desc" },
  });
  if (!a) throw new PaymentError("missing", 404);
  return safe(a);
}
export async function history(userId: string, page: number) {
  const [current, attempts, direct] = await Promise.all([
    getActiveSubscription(userId),
    prisma.checkoutAttempt.findMany({
      where: { order: { userId }, provider },
      include,
      orderBy: { createdAt: "desc" },
      skip: page * 20,
      take: 21,
    }),
    prisma.payment.findMany({
      where: { userId },
      include: { plan: true, subscription: true },
      orderBy: { createdAt: "desc" },
      skip: page * 20,
      take: 21,
    }),
  ]);
  return {
    current: current && {
      name: current.plan.name,
      status: current.status,
      start: current.startedAt,
      end: current.expiresAt,
    },
    more: attempts.length > 20 || direct.length > 20,
    items: attempts.slice(0, 20).map(safe),
    direct: direct.slice(0, 20).map((a) => ({
      id: a.id,
      name: a.plan.name,
      status: a.status,
      total: a.amount.toFixed(2),
      currency: a.currency,
      network: a.network,
      createdAt: a.createdAt,
      until: a.subscription?.expiresAt,
      txHash: a.tronVerifiedTxid ?? a.txid,
    })),
  };
}
