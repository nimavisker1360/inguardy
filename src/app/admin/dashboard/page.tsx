"use client";


import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AdminCard,
  EmptyState,
  ErrorState,
  LoadingState,
  StatCard,
  StatusBadge,
  TableWrap,
  daysRemaining,
  formatDate,
  tableClass,
  tdClass,
  thClass,
} from "@/components/admin/AdminUI";

export default function AdminDashboardPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/admin/stats", { cache: "no-store" });
      const payload = await response.json();

      if (!response.ok) {
        throw new Error(payload.message || "Failed to load admin dashboard");
      }

      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin dashboard");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  if (loading) return <LoadingState label="Loading dashboard" />;
  if (error) return <ErrorState message={error} onRetry={() => load().catch(() => undefined)} />;

  const stats = data?.stats || {};
  const cards = [
    ["Total Users", stats.totalUsers],
    ["New Users This Month", stats.newUsersThisMonth],
    ["Active Paid Subscriptions", stats.activePaidSubscriptions],
    ["Expiring in 7 days", stats.expiringSoonSubscriptions],
  ];
  const more = [
    ["AI Playbooks · Token Usage", Number(stats.playbookUsage?.tokens ?? 0).toLocaleString("en-US")],
    [
      "AI Playbooks · Estimated API Cost",
      stats.playbookUsage?.estimatedUsd == null
        ? "Unavailable"
        : "$" +
          Number(stats.playbookUsage.estimatedUsd).toFixed(5) +
          (stats.playbookUsage.missing ? " (partial)" : ""),
    ],
    ["Trial Users", stats.trialUsers],
    ["Free Users", stats.freeUsers],
    ["Expired Subscriptions", stats.expiredSubscriptions],
    ["Legacy · Under review", stats.paymentsUnderReview],
    ["Legacy · Confirmed", stats.confirmedPayments],
    ["Legacy · Rejected", stats.rejectedPayments],
    ["Historical revenue · USDT", stats.totalRevenueUSDT],
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([label, value]) => (
          <StatCard key={label} label={String(label)} value={String(value ?? "0")} />
        ))}
      </div>

      <AdminCard>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Whop payments</h2>
          <Link href="/admin/payments" className="text-sm font-semibold text-emerald-400 hover:underline">View payments →</Link>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
          {[
            ["After refunds", "$" + stats.whopRevenue],
            ["Gross USD", "$" + stats.whopGross],
            ["Confirmed", stats.whopConfirmed],
            ["Pending", stats.whopPending],
            ["Failed", stats.whopFailed],
            ["Needs review", stats.whopReview],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-slate-400">{label}</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </AdminCard>
      <details>
        <summary className="cursor-pointer text-sm font-medium">More account metrics, AI costs and legacy payments</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {more.map(([label, value]) => <StatCard key={label} label={String(label)} value={String(value ?? "0")} />)}
        </div>
      </details>
      <details>
        <summary className="cursor-pointer text-sm font-medium">AI usage management</summary>
        <Link className="mt-3 inline-flex rounded-xl border border-slate-300 px-4 py-3 font-semibold" href="/admin/ai-usage">AI Usage &amp; Cost Center →</Link>
      </details>
      {!!data.latestPaymentsUnderReview?.length && (
      <AdminCard>
        <h2 className="mb-3 text-sm font-semibold text-white">Legacy payments under review</h2>
        {!data.latestPaymentsUnderReview?.length ? (
          <EmptyState label="No payments under review." />
        ) : (
          <TableWrap>
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>User Email</th>
                  <th className={thClass}>Plan</th>
                  <th className={thClass}>Amount</th>
                  <th className={thClass}>Network</th>
                  <th className={thClass}>Submitted</th>
                  <th className={thClass}>Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {data.latestPaymentsUnderReview.map((payment: any) => (
                  <tr key={payment.id}>
                    <td className={tdClass}>{payment.user?.email}</td>
                    <td className={tdClass}>{payment.plan?.name}</td>
                    <td className={tdClass}>
                      {payment.amount} {payment.currency}
                    </td>
                    <td className={tdClass}>
                      <StatusBadge value={payment.network} />
                    </td>
                    <td className={tdClass}>{formatDate(payment.submittedAt)}</td>
                    <td className={tdClass}>
                      <Button asChild size="sm">
                        <Link href={`/admin/payments/${payment.id}`}>View</Link>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </AdminCard>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <AdminCard>
          <h2 className="mb-3 text-sm font-semibold text-white">Latest Registered Users</h2>
          {!data.latestUsers?.length ? (
            <EmptyState label="No users found." />
          ) : (
            <TableWrap>
              <table className={tableClass}>
                <thead>
                  <tr>
                    <th className={thClass}>Name</th>
                    <th className={thClass}>Email</th>
                    <th className={thClass}>Created</th>
                    <th className={thClass}>Plan</th>
                    <th className={thClass}>Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {data.latestUsers.map((user: any) => (
                    <tr key={user.id}>
                      <td className={tdClass}>{user.name}</td>
                      <td className={tdClass}>{user.email}</td>
                      <td className={tdClass}>{formatDate(user.createdAt)}</td>
                      <td className={tdClass}>{user.latestSubscription?.plan?.name || "None"}</td>
                      <td className={tdClass}>
                        <Button asChild size="sm">
                          <Link href={`/admin/users/${user.id}`}>View</Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </AdminCard>

        <AdminCard>
          <h2 className="mb-3 text-sm font-semibold text-white">Expiring Soon</h2>
          {!data.expiringSoon?.length ? (
            <EmptyState label="No subscriptions expire in the next 7 days." />
          ) : (
            <TableWrap>
              <table className={tableClass}>
                <thead>
                  <tr>
                    <th className={thClass}>User Email</th>
                    <th className={thClass}>Plan</th>
                    <th className={thClass}>Expires</th>
                    <th className={thClass}>Days</th>
                    <th className={thClass}>Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {data.expiringSoon.map((subscription: any) => (
                    <tr key={subscription.id}>
                      <td className={tdClass}>{subscription.user?.email}</td>
                      <td className={tdClass}>{subscription.plan?.name}</td>
                      <td className={tdClass}>{formatDate(subscription.expiresAt)}</td>
                      <td className={tdClass}>{daysRemaining(subscription.expiresAt)}</td>
                      <td className={tdClass}>
                        <Button asChild size="sm">
                          <Link href={`/admin/users/${subscription.userId}`}>View User</Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </AdminCard>
      </div>
    </div>
  );
}
