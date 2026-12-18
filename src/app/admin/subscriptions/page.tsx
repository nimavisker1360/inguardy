"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  RefreshCw,
  Search,
  CalendarPlus,
  X,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { LoginControls } from "@/components/admin/LoginControls";
import {
  formatDate,
  LoadingState,
  ErrorState,
} from "@/components/admin/AdminUI";
import s from "./subscriptions.module.css";

type Plan = {
  id: string;
  name: string;
  slug: string;
  durationDays: number;
  assignable: boolean;
};
type Term = {
  id: string;
  planId: string;
  plan: { name: string };
  status: string;
  startedAt: string;
  expiresAt: string;
  isCurrent: boolean;
  payment: { id: string; status: string; network: string } | null;
  checkoutOrder: {
    id: string;
    winner: { provider: string; status: string } | null;
  } | null;
};
type Account = {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  emailVerified: boolean;
  providers: string[];
  lastLogin?: string;
  blocked: boolean;
  protectedLogin: boolean;
  hasPurchase: boolean;
  displayId?: string;
  history: Term[];
  checkout: {
    id: string;
    status: string;
    whopEmail: string | null;
    planName: string;
  } | null;
};
type Report = {
  accounts: Account[];
  plans: Plan[];
  counts: { all: number; active: number; none: number; endingSoon: number };
  pagination: {
    total: number;
    page: number;
    totalPages: number;
    limit: number;
  };
};
const initial = {
  status: "",
  search: "",
  plan: "",
  expiringSoon: false,
  page: 1,
};
const labels: Record<string, string> = {
  ACTIVE: "Paid",
  MANUAL: "Manual",
  TRIAL: "Trial",
  FREE: "Free",
  EXPIRED: "Expired",
  CANCELED: "Canceled",
  SCHEDULED: "Scheduled",
  NONE: "No subscription",
};
const tabs = [
  { label: "All accounts", status: "", count: "all" },
  { label: "Active", status: "CURRENT", count: "active" },
  { label: "No subscription", status: "NONE", count: "none" },
  { label: "Expiring in 7 days", status: "SOON", count: "endingSoon" },
] as const;
const orderLink = (id: string) =>
  "/admin/payments?order=" + encodeURIComponent(id);
const title = (value: string) =>
  value.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
const planName = (name: string) => name.replace(/^Inguardy\s+/i, "");
const displayed = (a: Account) => a.history.find((h) => h.id === a.displayId);
function remaining(expiresAt: string) {
  const n = Math.ceil((Date.parse(expiresAt) - Date.now()) / 86400000);
  return n <= 0 ? "Ended" : n === 1 ? "1 day left" : n + " days left";
}
function Payment({ term }: { term: Term }) {
  const order = term.checkoutOrder;
  if (order?.winner)
    return (
      <Link href={orderLink(order.id)}>
        Whop · {title(order.winner.status)} <ArrowUpRight size={13} />
      </Link>
    );
  if (term.payment)
    return (
      <Link href={"/admin/payments/" + term.payment.id}>
        {term.payment.network} · {title(term.payment.status.toLowerCase())}{" "}
        <ArrowUpRight size={13} />
      </Link>
    );
  return (
    <span>{term.status === "MANUAL" ? "Manual grant" : "No payment"}</span>
  );
}
function AccessDialog({
  user,
  plans,
  close,
  reload,
}: {
  user: Account;
  plans: Plan[];
  close: () => void;
  reload: () => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const current = displayed(user);
  const extending = current?.isCurrent;
  const preferred = plans.find((p) => p.id === current?.planId);
  const [planId, choose] = useState(preferred?.id ?? "");
  const [days, duration] = useState(preferred?.durationDays ?? 30);
  const [note, setNote] = useState("Manual admin extension");
  const [saving, busy] = useState(false);
  const [error, fail] = useState("");
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  async function save() {
    if (!planId || saving || days <= 0 || !Number.isInteger(days)) return;
    busy(true);
    fail("");
    try {
      const r = await fetch("/api/admin/subscriptions/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.id,
          subscriptionId: extending ? current.id : undefined,
          planId,
          durationDays: days,
          note,
        }),
      });
      if (!r.ok)
        throw Error((await r.json()).message || "Unable to save access");
      toast.success(extending ? "Access extended" : "Access granted");
      close();
      await reload();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Unable to save access");
      busy(false);
    }
  }
  return (
    <dialog
      className={s.dialog}
      ref={dialog}
      aria-labelledby="access-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className={s.between}>
          <h2 id="access-title">
            {extending ? "Extend access" : "Grant access"}
          </h2>
          <button
            type="button"
            className={s.icon}
            aria-label="Close"
            onClick={close}
            disabled={saving}
          >
            <X size={17} />
          </button>
        </div>
        <p>{user.email}</p>
        <label>
          Plan
          <select
            required
            value={planId}
            onChange={(e) => {
              const p = plans.find((p) => p.id === e.target.value);
              choose(e.target.value);
              duration(p?.durationDays ?? 30);
            }}
          >
            <option value="">Choose a plan</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.durationDays} days
              </option>
            ))}
          </select>
        </label>
        <label>
          Days to add
          <input
            type="number"
            required
            min={1}
            value={days || ""}
            onChange={(e) => duration(Number(e.target.value))}
          />
        </label>
        <div className={s.buttons}>
          {[7, 30, 60, 90].map((d) => (
            <button
              type="button"
              key={d}
              className={s.btn}
              aria-pressed={days === d}
              onClick={() => duration(d)}
            >
              {d} days
            </button>
          ))}
        </div>
        <label>
          Admin note
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <p>
          Manual access{" "}
          {extending
            ? "extends from " + formatDate(current.expiresAt)
            : "starts today"}
          . No payment will be collected.
        </p>
        {error && (
          <p role="alert" className={s.danger}>
            {error}
          </p>
        )}
        <div className={s.buttons}>
          <button
            className={s.btn}
            type="button"
            onClick={close}
            disabled={saving}
          >
            Close
          </button>
          <button className={s.primary} disabled={!planId || saving}>
            {saving ? "Saving…" : extending ? "Extend access" : "Grant access"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function UserRow({
  user: u,
  open,
  reload,
  onGrant,
  onToggle,
}: {
  user: Account;
  open: boolean;
  reload: () => Promise<void>;
  onGrant: () => void;
  onToggle: () => void;
}) {
  const term = displayed(u);
  const state = term?.status ?? "NONE";
  const canGrant =
    !u.hasPurchase && !u.history.some((h) => h.status === "SCHEDULED");
  const [working, busy] = useState(false);
  const cancellable = u.history.find(
    (h) => h.isCurrent || h.status === "SCHEDULED" || h.status === "FREE",
  );
  async function cancel() {
    if (
      !cancellable ||
      working ||
      !window.confirm(
        "Cancel ALL current and scheduled access for " +
          u.email +
          "? This does not refund a payment.",
      )
    )
      return;
    busy(true);
    try {
      const res = await fetch(
        "/api/admin/subscriptions/" + cancellable.id + "/cancel",
        { method: "POST" },
      );
      if (!res.ok) throw Error();
      toast.success("Access canceled");
      await reload();
    } catch {
      toast.error("Could not cancel access");
    } finally {
      busy(false);
    }
  }
  const provider = u.checkout;
  const profile = "/admin/users/" + encodeURIComponent(u.id);
  return (
    <article className={s.record}>
      <div className={s.row}>
        <Link className={s.person} href={profile}>
          <span className={s.avatar} aria-hidden>
            {(u.name || u.email).trim().slice(0, 1).toUpperCase()}
          </span>
          <span>
            <strong>{u.email}</strong>
            <small>{u.name}</small>
            {u.blocked && <small className={s.danger}>Sign-in blocked</small>}
          </span>
        </Link>
        <div className={s.access}>
          <span className={s.badge} data-state={state}>
            {labels[state]}
          </span>
          {term && <small>{planName(term.plan.name)}</small>}
        </div>
        <div className={s.period}>
          {term ? (
            <>
              {term.isCurrent
                ? remaining(term.expiresAt)
                : state === "SCHEDULED"
                  ? "Starts"
                  : state === "CANCELED"
                    ? "Canceled"
                    : "Ended"}
              {state !== "CANCELED" && (
                <small>
                  {formatDate(
                    state === "SCHEDULED" ? term.startedAt : term.expiresAt,
                  )}
                </small>
              )}
            </>
          ) : (
            <>
              <span>Joined</span>
              <small>{formatDate(u.createdAt)}</small>
            </>
          )}
        </div>
        <div className={s.payment}>
          {provider ? (
            <Link href={orderLink(provider.id)}>
              Whop · {title(provider.status)} <ArrowUpRight size={13} />
            </Link>
          ) : term ? (
            <Payment term={term} />
          ) : (
            <span>No orders</span>
          )}
          {provider && <small>{planName(provider.planName)}</small>}
        </div>
        <div className={s.manage}>
          {canGrant && (
            <button className={s.grant} disabled={working} onClick={onGrant}>
              <CalendarPlus size={15} />
              {term?.isCurrent ? "Extend" : "Grant"}
            </button>
          )}
          <button
            className={s.btn}
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={"details-" + u.id}
          >
            Details <ChevronDown size={15} />
          </button>
        </div>
      </div>
      {open && (
        <div id={"details-" + u.id} className={s.details}>
          <div className={s.between}>
            <div>
              <h3>Account</h3>
              <p>
                {u.providers
                  .map((v) => (v === "credential" ? "Email" : title(v)))
                  .join(" · ")}{" "}
                · {u.emailVerified ? "Verified" : "Unverified"} · Joined{" "}
                {formatDate(u.createdAt)}
              </p>
              {u.lastLogin && <p>Last login · {formatDate(u.lastLogin)}</p>}
              {provider?.whopEmail && <p>Whop email · {provider.whopEmail}</p>}
            </div>
            <Link href={profile} className={s.btn}>
              <UserRound size={15} />
              View profile
            </Link>
          </div>
          <h3>Subscription history ({u.history.length})</h3>
          {u.history.length === 0 && <p>No subscription has been issued.</p>}
          {u.history.map((h) => (
            <div key={h.id} className={s.history}>
              <strong>{planName(h.plan.name)}</strong>
              <span>{labels[h.status]}</span>
              <span>
                {formatDate(h.startedAt)} – {formatDate(h.expiresAt)}
              </span>
              <Payment term={h} />
            </div>
          ))}
          {!canGrant && (
            <p>
              Manual changes are unavailable for purchased or scheduled periods.
            </p>
          )}
          <div className={s.controls}>
            {cancellable && (
              <button className={s.cancel} disabled={working} onClick={cancel}>
                Cancel access
              </button>
            )}
            <LoginControls user={u} reload={reload} />
          </div>
        </div>
      )}
    </article>
  );
}

export default function AdminSubscriptionsPage() {
  const [filters, change] = useState(initial);
  const [input, search] = useState("");
  const [version, refresh] = useState(0);
  const [data, set] = useState<Report>();
  const [loading, load] = useState(true);
  const [error, fail] = useState(false);
  const [expanded, expand] = useState("");
  const [target, grant] = useState<Account>();
  const update = useCallback((patch: Partial<typeof initial>) => {
    expand("");
    change((prev) => ({ ...prev, page: 1, ...patch }));
  }, []);
  const reload = useCallback(async () => {
    refresh((v) => v + 1);
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (input.trim() !== filters.search) update({ search: input.trim() });
    }, 250);
    return () => clearTimeout(timer);
  }, [filters.search, input, update]);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      ...filters,
      page: String(filters.page),
      expiringSoon: String(filters.expiringSoon),
      limit: "20",
    });
    load(true);
    fail(false);
    fetch("/api/admin/subscriptions?" + params, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const result: Report = await r.json();
        if (controller.signal.aborted) return;
        if (filters.page > result.pagination.totalPages) {
          update({ page: result.pagination.totalPages });
          return;
        }
        set(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) load(false);
      });
    return () => controller.abort();
  }, [filters, version, update]);
  if (error)
    return <ErrorState message="Unable to load accounts" onRetry={reload} />;
  if (!data) return <LoadingState label="Loading accounts" />;
  const { counts, pagination: pg, accounts, plans } = data;
  const tab = filters.expiringSoon ? "SOON" : filters.status;
  const reset = () => {
    search("");
    update(initial);
  };
  const filtered = !!(input || tab || filters.plan);
  return (
    <div className={s.root}>
      {target && (
        <AccessDialog
          user={target}
          plans={plans.filter((p) => p.assignable)}
          close={() => grant(undefined)}
          reload={reload}
        />
      )}
      <header className={s.top}>
        <h2>Account access</h2>
        <Link href="/admin/subscriptions/features" className={s.btn}>Feature Matrix</Link>
        <button className={s.btn} onClick={reload} disabled={loading}>
          <RefreshCw className={loading ? "animate-spin" : ""} size={15} />
          Refresh
        </button>
      </header>
      <section className={s.panel}>
        <div className={s.tabs}>
          {tabs.map((t) => (
            <button
              key={t.count}
              aria-pressed={tab === t.status}
              onClick={() =>
                update({
                  status: t.status === "SOON" ? "" : t.status,
                  expiringSoon: t.status === "SOON",
                  plan: "",
                })
              }
            >
              {t.label} <span>{counts[t.count]}</span>
            </button>
          ))}
        </div>
        <div className={s.filters}>
          <label>
            <Search size={17} />
            <input
              type="search"
              aria-label="Search accounts"
              placeholder="Search name, account or Whop email"
              maxLength={320}
              value={input}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <select
            aria-label="Subscription status"
            value={tab}
            onChange={(e) =>
              update({
                status: e.target.value === "SOON" ? "" : e.target.value,
                expiringSoon: e.target.value === "SOON",
                plan: e.target.value === "NONE" ? "" : filters.plan,
              })
            }
          >
            <option value="">All statuses</option>
            <option value="CURRENT">All active</option>
            <option value="SOON">Expiring in 7 days</option>
            {Object.entries(labels).map(([id, label]) => (
              <option value={id} key={id}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="Plan"
            value={filters.plan}
            disabled={tab === "NONE"}
            onChange={(e) => update({ plan: e.target.value })}
          >
            <option value="">All plans</option>
            {plans.map((p) => (
              <option key={p.id} value={p.slug}>
                {planName(p.name)}
              </option>
            ))}
          </select>
          {filtered && (
            <button className={s.reset} onClick={reset}>
              Clear
            </button>
          )}
        </div>
        <div className={s.heading}>
          <span>Account</span>
          <span>Subscription</span>
          <span>Dates</span>
          <span>Latest order</span>
          <span>Actions</span>
        </div>
        <div aria-busy={loading} className={s.list}>
          {accounts.map((u) => (
            <UserRow
              key={u.id}
              user={u}
              open={expanded === u.id}
              onToggle={() => expand(u.id === expanded ? "" : u.id)}
              onGrant={() => grant(u)}
              reload={reload}
            />
          ))}
          {!accounts.length && (
            <div className={s.empty}>
              <Search size={24} />
              No matching accounts.
              {filtered && (
                <button className={s.btn} onClick={reset}>
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>
        <footer className={s.footer}>
          <span aria-live="polite">
            {pg.total} {pg.total === 1 ? "account" : "accounts"} · Newest first
          </span>
          {pg.totalPages > 1 && (
            <div className={s.buttons}>
              <button
                className={s.icon}
                aria-label="Previous"
                disabled={loading || pg.page <= 1}
                onClick={() => update({ page: pg.page - 1 })}
              >
                <ChevronLeft size={17} />
              </button>
              {pg.page} / {pg.totalPages}
              <button
                className={s.icon}
                aria-label="Next"
                disabled={loading || pg.page >= pg.totalPages}
                onClick={() => update({ page: pg.page + 1 })}
              >
                <ChevronRight size={17} />
              </button>
            </div>
          )}
        </footer>
      </section>
    </div>
  );
}
