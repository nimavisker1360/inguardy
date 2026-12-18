"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { LoginControls, BlockedEmails } from "@/components/admin/LoginControls";
import { Button } from "@/components/ui/button";
import {
  AdminCard,
  EmptyState,
  ErrorState,
  LoadingState,
  StatusBadge,
  TableWrap,
  daysRemaining,
  formatDate,
  inputClass,
  selectClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/admin/AdminUI";

export default function AdminUsersPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [sortBy, setSortBy] = useState("createdAt");
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({ page: String(page), limit: "20", sortBy });
      if (search) params.set("search", search);
      if (filter) params.set("filter", filter);
      const response = await fetch(`/api/admin/users?${params}`, { cache: "no-store" });
      const payload = await response.json();

      if (!response.ok) throw new Error(payload.message || "Failed to load users");
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load users");
    } finally {
      setLoading(false);
    }
  }, [filter, page, search, sortBy]);

  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  if (loading && !data) return <LoadingState label="Loading users" />;
  if (error) return <ErrorState message={error} onRetry={() => load().catch(() => undefined)} />;

  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };

  return (
    <div className="space-y-4">
      <AdminCard>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_220px_220px_auto]">
          <input className={inputClass} aria-label="Search users" placeholder="Name, account or Whop email" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
          <select className={selectClass} value={filter} onChange={(event) => { setFilter(event.target.value); setPage(1); }}>
            <option value="">All Users</option>
            <option value="admins">Admins</option>
            <option value="trial">Trial Users</option>
            <option value="free">Free Users</option>
            <option value="active-paid">Active Paid Users</option>
            <option value="expired">Expired Users</option>
            <option value="payment-under-review">Payment Under Review</option>
            <option value="created-this-month">Created This Month</option>
          </select>
          <select className={selectClass} value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
            <option value="createdAt">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="expiresSoon">Subscription expires soon</option>
            <option value="mostTrades">Most trades</option>
            <option value="mostPayments">Most legacy payments</option>
          </select>
          <Button type="button" variant="outline" className="border-slate-700 text-slate-100 hover:bg-slate-800" onClick={() => load()}>
            Refresh
          </Button>
        </div>
      </AdminCard>

      <BlockedEmails entries={data?.blockedEmails || []} reload={load} />
      <AdminCard>
        {!data?.users?.length ? (
          <EmptyState label="No users match the selected filters." />
        ) : (
          <TableWrap>
            <table className={tableClass}>
              <thead><tr>{["User", "Orders", "Plan", "Access", "Activity", "Action"].map(label=><th className={thClass} key={label}>{label}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-800">
                {data.users.map((user: any) => (
                  <tr key={user.id}>
                    <td className={tdClass}>
                      <Link href={`/admin/users/${user.id}`} className="font-semibold text-white hover:underline">{user.name}</Link>
                      <div className="text-xs">{user.email}</div>
                      <div className="text-xs text-slate-400">{user.role} · {user.authProvider || "—"} · Joined {formatDate(user.createdAt)}</div>
                      {user.blocked && <div className="mt-1 text-xs font-semibold text-red-500">Sign-in blocked</div>}
                    </td>
                    <td className={tdClass}>
                      <Link className="font-semibold text-emerald-400 hover:underline" href={`/admin/users/${user.id}#orders`}>{user.whopOrders} Whop</Link>
                      <div className="text-xs text-slate-400">{user.paymentCount} legacy</div>
                    </td>
                    <td className={tdClass}>{user.sandboxAccess ? "Sandbox · "+(user.sandboxAccess.current?.tier??"Free"):user.latestSubscription?.plan?.name || "None"}
                      <div className="mt-1"><StatusBadge value={user.sandboxAccess?(user.sandboxAccess.current?"ACTIVE":"NONE"):user.latestSubscription?.status || "NONE"} /></div>
                    </td>
                    <td className={tdClass}>{formatDate(user.sandboxAccess?(user.sandboxAccess.end?new Date(user.sandboxAccess.end).toISOString():null):user.latestSubscription?.expiresAt)}
                      <div className="text-xs text-slate-400">{user.sandboxAccess?.remainingDays??daysRemaining(user.latestSubscription?.expiresAt) ?? "—"} days left</div>
                    </td>
                    <td className={tdClass}>{user.tradeCount} trades · {user.screenshotsCount} screenshots
                      <div className="text-xs text-slate-400">Last login · {formatDate(user.lastLogin)}</div>
                    </td>
                    <td className={tdClass}>
                      <div className="flex min-w-[185px] flex-wrap gap-2">
                        <Button type="button" size="sm" variant="outline" className="border-amber-600 text-amber-400" onClick={async()=>{
                          try{
                            const result=await fetch("/api/admin/payments/whop-sandbox",{method:"POST",headers:{"Content-Type":"application/json"},
                              body:JSON.stringify({action:"tester",userId:user.id,enabled:!user.sandboxTester})});
                            if(!result.ok)throw Error();
                            toast.success("Sandbox access updated");
                            await load();
                          }catch{toast.error("Could not update Sandbox access");}
                        }}>{user.sandboxTester?"Disable":"Enable"} Sandbox Tester</Button>
                        {user.sandboxTester && <Link className="text-amber-400 self-center" href={"/admin/payments/whop-sandbox?tester="+encodeURIComponent(user.id)}>Testing Center</Link>}
                        <Button asChild size="sm"><Link href={`/admin/users/${user.id}`}>View</Link></Button>
                        <Button asChild size="sm" variant="outline" className="border-slate-700 text-slate-100 hover:bg-slate-800"><Link href={`/admin/users/${user.id}#billing`}>Billing</Link></Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(user.email).then(() => toast.success("Email copied"))}>Copy</Button>
                        <LoginControls user={user} reload={load} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </AdminCard>

      <div className="flex items-center justify-between text-sm text-slate-400">
        <span>{pagination.total} users</span>
        <div className="flex gap-2">
          <Button type="button" size="sm" disabled={page <= 1} onClick={() => setPage((value) => Math.max(value - 1, 1))}>Previous</Button>
          <span className="px-2 py-1">Page {pagination.page} of {pagination.totalPages}</span>
          <Button type="button" size="sm" disabled={page >= pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Next</Button>
        </div>
      </div>
    </div>
  );
}
