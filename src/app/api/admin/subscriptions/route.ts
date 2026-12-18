import type { Prisma, SubscriptionStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { whopEnabled } from "@/lib/billing";
import { normalizeLogin } from "@/lib/login-policy";
import {
  isAdminUser,
  isAdminPanelOnlyUser,
  requireAdmin,
} from "@/lib/server-auth";
import { activeSubscriptionWhere } from "@/lib/subscription-policy";
import { apiError, handleApiError, parsePageLimit } from "@/lib/payments-api";

export const dynamic = "force-dynamic";

const statuses = [
  "ACTIVE",
  "EXPIRED",
  "CANCELED",
  "TRIAL",
  "FREE",
  "MANUAL",
  "NONE",
  "CURRENT",
  "SCHEDULED",
];
const running: SubscriptionStatus[] = ["ACTIVE", "MANUAL", "TRIAL", "FREE"];
const whop = { provider: "whop", environment: "production" };

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const params = new URL(request.url).searchParams;
    const status = params.get("status")?.trim().toUpperCase();
    const search = params.get("search")?.trim().slice(0, 320);
    const plan = params.get("plan")?.trim();
    const expiring = params.get("expiringSoon") === "true";
    const { page, limit, skip } = parsePageLimit(params);
    if (
      !Number.isSafeInteger(skip) ||
      skip > 2147483647 ||
      !Number.isInteger(page) ||
      !Number.isInteger(limit)
    )
      return apiError("Invalid page");
    if (status && !statuses.includes(status))
      return apiError("Invalid subscription filter");

    const now = new Date();
    const soon = new Date(+now + 7 * 86400000);
    const current = activeSubscriptionWhere(now);
    const ending = { AND: [current, { expiresAt: { lte: soon } }] };
    const conditions: Prisma.SubscriptionWhereInput[] = [];
    if (plan) conditions.push({ plan: { slug: plan } });
    if (expiring) conditions.push(ending);
    if (status === "CURRENT") conditions.push(current);
    else if (status === "EXPIRED")
      conditions.push({
        OR: [
          { status: "EXPIRED" },
          { status: { in: running }, expiresAt: { lte: now } },
        ],
      });
    else if (status === "SCHEDULED")
      conditions.push({ status: { in: running }, startedAt: { gt: now } });
    else if (status === "CANCELED") conditions.push({ status });
    else if (status && status !== "NONE")
      conditions.push({
        status: status as SubscriptionStatus,
        startedAt: { lte: now },
        expiresAt: { gt: now },
      });

    const contains = { contains: search, mode: "insensitive" as const };
    // Start with logins. Paginating subscription rows first omits new users and splits history.
    const base: Prisma.UserWhereInput = {
      loginDeletedAt: null,
      ...(search
        ? {
            OR: [
              { email: contains },
              { name: contains },
              {
                checkoutOrders: {
                  some: {
                    attempts: {
                      some: {
                        ...whop,
                        OR: [
                          { accountEmail: contains },
                          { whopEmail: contains },
                        ],
                      },
                    },
                  },
                },
              },
            ],
          }
        : {}),
    };
    const where: Prisma.UserWhereInput = {
      ...base,
      subscriptions: {
        ...(status === "NONE" ? { none: {} } : {}),
        ...(conditions.length ? { some: { AND: conditions } } : {}),
      },
    };

    const [total, users, plans, all, active, none, endingSoon] =
      await prisma.$transaction([
        prisma.user.count({ where }),
        prisma.user.findMany({
          where,
          skip,
          take: limit,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            createdAt: true,
            emailVerified: true,
            sessions: {
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { createdAt: true },
            },
            accounts: { select: { providerId: true } },
            subscriptions: {
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              select: {
                id: true,
                planId: true,
                status: true,
                startedAt: true,
                expiresAt: true,
                plan: { select: { name: true, isFree: true, isTrial: true } },
                payment: { select: { id: true, status: true, network: true } },
                checkoutOrder: {
                  select: {
                    id: true,
                    winner: { select: { provider: true, status: true } },
                  },
                },
              },
            },
            checkoutOrders: {
              where: { attempts: { some: whop } },
              orderBy: { createdAt: "desc" },
              take: 1,
              select: {
                id: true,
                planName: true,
                attempts: {
                  where: whop,
                  take: 1,
                  orderBy: { createdAt: "desc" },
                  select: { status: true, whopEmail: true },
                },
              },
            },
          },
        }),
        prisma.plan.findMany({
          where: {
            OR: [
              { subscriptions: { some: {} } },
              { isActive: true, tier: whopEnabled() ? { not: null } : null },
            ],
          },
          select: {
            id: true,
            slug: true,
            name: true,
            durationDays: true,
            isTrial: true,
            isFree: true,
            isActive: true,
            tier: true,
          },
          orderBy: [{ displayOrder: "asc" }, { durationDays: "asc" }],
        }),
        prisma.user.count({ where: base }),
        prisma.user.count({
          where: { ...base, subscriptions: { some: current } },
        }),
        prisma.user.count({ where: { ...base, subscriptions: { none: {} } } }),
        prisma.user.count({
          where: { ...base, subscriptions: { some: ending } },
        }),
      ]);
    const blocked = new Set(
      (
        await prisma.blockedEmail.findMany({
          where: { email: { in: users.map((u) => normalizeLogin(u.email)) } },
          select: { email: true },
        })
      ).map((row) => row.email),
    );
    const accounts = users.map((user) => {
      const history = user.subscriptions.map((sub) => {
        const status = running.includes(sub.status)
          ? sub.expiresAt <= now
            ? "EXPIRED"
            : sub.startedAt > now
              ? "SCHEDULED"
              : sub.status
          : sub.status;
        const isCurrent =
          status === "TRIAL"
            ? sub.plan.isTrial
            : (status === "ACTIVE" || status === "MANUAL") &&
              !sub.plan.isFree &&
              !sub.plan.isTrial;
        return { ...sub, status, isCurrent };
      });
      const currentTerm = history
        .filter((h) => h.isCurrent)
        .sort(
          (a, b) =>
            Number(a.plan.isTrial) - Number(b.plan.isTrial) ||
            +b.expiresAt - +a.expiresAt,
        )[0];
      const next = history
        .filter((h) => h.status === "SCHEDULED")
        .sort((a, b) => +a.startedAt - +b.startedAt)[0];
      const latest = user.checkoutOrders[0];
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        createdAt: user.createdAt,
        emailVerified: user.emailVerified,
        lastLogin: user.sessions[0]?.createdAt,
        providers: user.accounts.map((a) => a.providerId),
        protectedLogin: isAdminUser(user) || isAdminPanelOnlyUser(user),
        blocked: blocked.has(normalizeLogin(user.email)),
        history,
        displayId: (currentTerm ?? next ?? history[0])?.id,
        hasPurchase:
          whopEnabled() &&
          user.subscriptions.some(
            (sub) =>
              sub.status === "ACTIVE" &&
              sub.expiresAt > now &&
              sub.checkoutOrder?.winner?.provider === "whop",
          ),
        checkout: latest
          ? { id: latest.id, planName: latest.planName, ...latest.attempts[0] }
          : null,
      };
    });
    return Response.json(
      {
        success: true,
        accounts,
        counts: { all, active, none, endingSoon },
        plans: plans.map((p) => ({
          ...p,
          assignable:
            p.isActive &&
            !p.isFree &&
            !p.isTrial &&
            (!whopEnabled() || !!p.tier),
        })),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error, "Failed to load accounts");
  }
}
