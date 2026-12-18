"use client";
import { useEffect, useState } from "react";
import { AdminCard, inputClass } from "@/components/admin/AdminUI";
import { pricing } from "@/lib/billing";
import type { Rules } from "@/server/ai/feature-rules";
import { LocalTime } from "@/components/LocalTime";
import { useLanguage } from "@/lib/language-context";
type Plan = {
  id: string;
  name: string;
  slug: string;
  tier: string;
  whopProduct: string;
  whopVariant: string;
  priceUSDT: string;
  durationDays: number;
  popular: boolean;
  isActive: boolean;
  aiRules: Rules;
  aiAnalysis: boolean;
  advancedAnalytics: boolean;
  exportEnabled: boolean;
  aiUnlimited: boolean;
  displayOrder: number;
  updatedAt: string;
  syncAt: string;
  syncError: string | null;
  methods: string[];
};
const url = "/api/admin/billing/plans";
export default function Plans() {
  const fa = useLanguage().language === "fa",
    t = (a: string, b: string) => (fa ? b : a);
  const [plans, set] = useState<Plan[]>([]),
    [selected, pick] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState(false),
    [enabled, flag] = useState(false);
  async function load(body?: unknown) {
    wait(true);
    fail(false);
    try {
      if (
        body &&
        !(
          await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          })
        ).ok
      )
        throw Error();
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw Error();
      const data = await r.json();
      set(data.plans);
      flag(data.enabled);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const p = plans.find((p) => p.id === selected) ?? plans[0];
  function patch(change: Partial<Plan>) {
    set(plans.map((x) => (x.id === p.id ? { ...x, ...change } : x)));
  }
  const discount =
    p &&
    pricing(
      Number(p.priceUSDT),
      p.durationDays,
      Number(
        plans.find((x) => x.tier === p.tier && x.durationDays === 30)
          ?.priceUSDT,
      ),
    );
  const btn =
    "rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold">
          Whop · {enabled ? t("Active", "فعال") : t("Standby", "آماده")} · USD
        </h2>
        <button
          className={btn}
          disabled={busy}
          onClick={() => load({ sync: true })}
        >
          {busy
            ? t("Checking…", "در حال بررسی…")
            : t("Sync with Whop", "همگام‌سازی با Whop")}
        </button>
      </div>
      {error && (
        <button role="alert" onClick={() => load()}>
          {t(
            "Could not save or load. Check limits and time zone, then reload.",
            "ثبت یا بارگذاری ناموفق بود. محدودیت و منطقه زمانی را بررسی و بازخوانی کنید.",
          )}
        </button>
      )}
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {plans.map((x) => (
          <button
            className={
              "rounded-xl border p-3 text-start text-sm " +
              (p.id === x.id
                ? "border-blue-500 bg-blue-500/10"
                : "border-slate-600")
            }
            key={x.id}
            onClick={() => pick(x.id)}
          >
            <b>{x.slug}</b> · ${x.priceUSDT}
            <div
              className={x.syncError ? "text-amber-500" : "text-emerald-500"}
            >
              {x.syncError ||
                (!x.isActive
                  ? t("Disabled", "غیرفعال")
                  : t("Matched", "تأیید شد"))}
            </div>
          </button>
        ))}
      </div>
      {p && (
        <AdminCard>
          <form
            className="grid gap-5 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              void load({
                id: p.id,
                name: p.name,
                price: Number(p.priceUSDT),
                displayOrder: p.displayOrder,
                popular: p.popular,
                isActive: p.isActive,
                advancedAnalytics: p.advancedAnalytics,
                exportEnabled: p.exportEnabled,
                aiAnalysis: p.aiAnalysis,
                aiUnlimited: p.aiUnlimited,
                aiRules: p.aiRules,
                updatedAt: p.updatedAt,
              });
            }}
          >
            <fieldset disabled={busy} className="grid min-w-0 gap-4">
              <p className="break-all">
                {p.id} · {p.whopProduct} · {p.whopVariant} · {p.durationDays}{" "}
                {t("days · One-time", "روز · یک‌باره")} ·{" "}
                {p.syncAt && <LocalTime value={p.syncAt} />}
              </p>
              <p>{p.methods.join(" · ")}</p>
              <div className="flex flex-wrap gap-3">
                <label>
                  {t("Name", "نام")}{" "}
                  <input
                    className={inputClass}
                    value={p.name}
                    onChange={(e) => patch({ name: e.target.value })}
                  />
                </label>
                <label>
                  USD{" "}
                  <input
                    type="number"
                    min=".01"
                    step=".01"
                    className={inputClass + " w-28"}
                    value={p.priceUSDT}
                    onChange={(e) => patch({ priceUSDT: e.target.value })}
                  />
                </label>
                <label>
                  {t("Order", "ترتیب")}{" "}
                  <input
                    className={inputClass + " w-20"}
                    type="number"
                    value={p.displayOrder}
                    onChange={(e) => patch({ displayOrder: +e.target.value })}
                  />
                </label>
              </div>
              <p>
                {discount.percent > 0 && discount.savings > 0 && `$${discount.savings} (${discount.percent}%) · `}
                {t(
                  "Savings follow the 30-day price. Local edits never change Whop. A mismatch blocks checkout.",
                  "تخفیف از قیمت ۳۰ روزه محاسبه می‌شود. ویرایش داخلی قیمت Whop را تغییر نمی‌دهد. اختلاف قیمت خرید را متوقف می‌کند.",
                )}
              </p>
              <div className="flex flex-wrap gap-4">
                {(
                  [
                    "isActive",
                    "popular",
                  ] as const
                ).map((k, i) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={p[k]}
                      onChange={(e) => patch({ [k]: e.target.checked })}
                    />{" "}
                    {t(
                      [
                        "Active",
                        "Most popular",
                        "Analytics",
                        "Export",
                        "AI",
                        "Unlimited shared AI",
                      ][i],
                      [
                        "فعال",
                        "محبوب‌ترین",
                        "تحلیل",
                        "خروجی",
                        "هوش مصنوعی",
                        "مصرف مشترک نامحدود",
                      ][i],
                    )}
                  </label>
                ))}
              </div>
              <a className="font-semibold text-blue-600 underline" href="/admin/subscriptions/features">Feature Matrix →</a>
              <button className={btn}>
                {t("Save and verify", "ثبت و بررسی")}
              </button>
            </fieldset>
          </form>
        </AdminCard>
      )}
    </div>
  );
}

