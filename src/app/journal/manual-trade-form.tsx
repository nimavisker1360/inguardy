"use client";
import {PickChart, uploadChart, type PendingChart} from "@/components/journal/PrivateScreenshots";
import {LocalTime} from "@/components/LocalTime";
import { useLeaveGuard } from "@/components/journal/useLeaveGuard";

import Link from "next/link";
import type { Summary } from "@/lib/checklists/run";
import type { PlaybookStrategyDto } from "@/types/playbooks";
import type { Plan, FrozenTemplate } from "@/lib/checklists/discipline";
import { csv } from "@/lib/playbooks/rules";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, ListChecks, Plus, Save, X } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/language-context";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="space-y-1 text-xs font-medium uppercase text-slate-400">
      {label}
      {children}
    </label>
  );
}

const inputClass =
  "h-10 w-full rounded-lg border border-slate-800 bg-[#111827] px-3 text-sm normal-case text-[#E5E7EB] outline-none focus:border-blue-600";
const textareaClass =
  "w-full rounded-lg border border-slate-800 bg-[#111827] px-3 py-2 text-sm normal-case text-[#E5E7EB] outline-none focus:border-blue-600";

function formValue(value: FormDataEntryValue | null) {
  const text = String(value || "").trim();
  return text ? text : undefined;
}

type CreateTradeResponse = {
  trade?: {
    id?: string;
    _id?: string;
  };
  message?: string;
  errors?: string[];
};

export function ManualTradeForm({
  accountId,
  accountLabel,
  check: initial,
}: {
  accountId?: string;
  accountLabel?: string;
  check?: (Summary & { missing: string[] }) | null;
} = {}) {
  const router = useRouter();
  const { t, language } = useLanguage();
  const formRef = useRef<HTMLFormElement>(null);
  const [chart, setChart] = useState<PendingChart|null>(null);
  const [open, setOpen] = useState(!!initial);
  const c = (key: string) => t("journal.checks." + key);
  const [saving, setSaving] = useState(false);

  const [dirty, mark] = useState(false);
  const leaving = useLeaveGuard(dirty, c("discard"));
  function toggleForm() {
    if (saving || (open && dirty && !confirm(c("discard")))) return;
    mark(false);
    if(open) setChart(null);
    setOpen(!open);
  }
  const [books, setBooks] = useState<PlaybookStrategyDto[]>([]);
  const [available, setAvailable] = useState<Summary[]>([]);
  const [book, setBook] = useState<PlaybookStrategyDto>();
  const [check, setCheck] = useState<(Summary & { missing?: string[] }) | null | undefined>(initial);
  const plan = check ? (check.strategySnapshot as Plan | null) : book;
  const links = check ? ((check.checklistSnapshot || []) as FrozenTemplate[]) : book?.checklists || [];
  const requestKey = useRef("");
  const contextKey = check?.id || book?.id || "empty";
  const symbols = csv(book?.symbols || ""),
    frames = csv(book?.timeframes || "");
  useEffect(() => {
    if (!open || initial) return;
    const controller = new AbortController();
    const get = (path: string) =>
      fetch("/api/journal/" + path, { signal: controller.signal }).then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      });
    Promise.all([get("playbooks?active=true"), get("checklists/runs?available=1")])
      .then(([p, d]) => {
        setBooks(p.playbooks);
        setAvailable(
          d.checks.filter((r: Summary) => !accountId || !r.accountId || r.accountId === accountId),
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) toast.error("Could not load plans");
      });
    return () => controller.abort();
  }, [open, initial, accountId]);
  async function submitTrade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    if (!requestKey.current) requestKey.current = crypto.randomUUID();
    const payload = {
      journalRequestId: requestKey.current,
      playbookId: book?.id,
      playbookVersion: book?.version,
      timeframe: formValue(formData.get("timeframe")),
      checkId: check?.id,
      checkRevision: check?.revision,
      decisionReason: formData.get("decisionReason"),
      symbol: formValue(formData.get("symbol")),
      side: formValue(formData.get("side")),
      entryPrice: formValue(formData.get("entryPrice")),
      exitPrice: formValue(formData.get("exitPrice")),
      stopLoss: formValue(formData.get("stopLoss")),
      takeProfit: formValue(formData.get("takeProfit")),
      lotSize: formValue(formData.get("lotSize")),
      riskAmount: formValue(formData.get("riskAmount")),
      profitLoss: formValue(formData.get("profitLoss")),
      entryTime: new Date(String(formData.get("entryTime"))).toISOString(),
      exitTime: formData.get("exitTime")
        ? new Date(String(formData.get("exitTime"))).toISOString()
        : undefined,
      status: formValue(formData.get("status")),
      strategy: formValue(formData.get("strategy")),
      setup: formValue(formData.get("setup")),
      emotion: formValue(formData.get("emotion")),
      mistakes: formValue(formData.get("mistakes")),
      notes: formValue(formData.get("notes")),
      accountId: check?.accountId || accountId,
    };

    if (payload.status === "CLOSED" && payload.profitLoss === undefined) {
      toast.error(
        language === "fa"
          ? "سود و زیان نهایی معامله را از گزارش بروکر وارد کنید."
          : "Enter the final P&L from your broker for a closed trade.",
      );
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/journal/trades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as CreateTradeResponse;

      if (!response.ok) {
        toast.error(Array.isArray(data.errors) ? data.errors.join(", ") : data.message);
        return;
      }

      const savedId = data.trade?.id || data.trade?._id;
      if(savedId && chart) {
        try { await uploadChart(savedId,chart); }
        catch { toast.error("Trade saved. Upload failed. Retry in Trade Details."); }
        setChart(null);
      }
      toast.success(
        language === "fa"
          ? "معامله ذخیره شد. با افزودن اسکرین‌شات‌ها و تکمیل بررسی ادامه دهید."
          : "Trade saved. Continue to review.",
      );
      leaving.current = true;
      mark(false);
      requestKey.current = "";
      formRef.current?.reset();
      setOpen(false);
      const tradeId = data.trade?.id || data.trade?._id;

      if (tradeId) {
        router.push(
          accountId
            ? `/journal/${tradeId}?accountId=${encodeURIComponent(accountId)}`
            : `/journal/${tradeId}`,
        );
      } else {
        router.refresh();
      }
    } catch {
      toast.error(t("journal.manualTrade.createFailed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={toggleForm}
        className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-blue-500"
      >
        {open ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
        {open ? t("journal.manualTrade.close") : t("journal.manualTrade.newTrade")}
      </button>

      {!check && (
        <Link
          className="ms-3 inline-flex text-sm font-semibold text-blue-500"
          href={
            "/journal/checklists/run?" +
            new URLSearchParams({
              ...(accountId ? { account: accountId } : {}),
              ...(book ? { playbook: book.id } : {}),
            })
          }
        >
          {c("start")}
        </Link>
      )}
      {open && (
        <form
          ref={formRef}
          onChange={() => {
            leaving.current = false;
            mark(true);
          }}
          onSubmit={submitTrade}
          className="rounded-lg border border-slate-800 bg-[#0F172A] p-4 shadow-sm"
        >
          {!initial && (
            <div className="mb-4 grid gap-3 md:grid-cols-2">
              <Field label={c("playbook")}>
                <select
                  className={inputClass}
                  name="playbookId"
                  value={book?.id || ""}
                  onChange={(e) => {
                    setBook(books.find((b) => b.id === e.target.value));
                    setCheck(null);
                  }}
                >
                  <option value="">{c("none")}</option>
                  {books.map((b) => (
                    <option value={b.id} key={b.id}>
                      {b.name} · v{b.version}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={c("chooseCheck")}>
                <select
                  className={inputClass}
                  name="savedCheck"
                  value={check?.id || ""}
                  onChange={(e) => {
                    const r = available.find((r) => r.id === e.target.value);
                    setCheck(r);
                    setBook(books.find((b) => b.id === r?.playbookId));
                  }}
                >
                  <option value="">{c("none")}</option>
                  {available
                    .filter((r) => !book || book.id === r.playbookId)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.symbol} · {r.direction} · {r.timeframe} · {r.playbookName || r.templateName} ·{" "}
                        {r.checkedAt && <LocalTime value={r.checkedAt}/>}
                      </option>
                    ))}
                </select>
              </Field>
            </div>
          )}
          {(plan || links.length > 0) && (
            <div className="mb-3 space-y-2 rounded-lg border border-blue-500/30 p-3 text-sm">
              {plan && (
                <>
                  <strong>
                    {c("plan")} · {plan.name} · v{plan.version}
                  </strong>
                  <div>
                    {c("plannedRisk")} {plan.riskPerTrade == null ? "—" : plan.riskPerTrade + "%"}　
                    {c("plannedRR")} {plan.minRiskReward == null ? "—" : "1 : " + plan.minRiskReward}　
                    {c("riskDaily")} {plan.maxDailyRisk == null ? "—" : plan.maxDailyRisk + "%"}
                  </div>
                </>
              )}
              {links.map((l) => (
                <span key={l.id} className="me-2 inline-block rounded bg-blue-500/10 px-2 py-1 text-xs">
                  {l.title} · {c(l.stage || "BEFORE")}
                  {l.isDefault ? " ★" : ""}
                </span>
              ))}
            </div>
          )}
          {check && (
            <div key={check.id} className="mb-4 grid gap-2 rounded-lg border border-amber-500/40 p-3 text-sm">
              <Link href={"/journal/checklists/run?id=" + check.id} className="font-semibold text-blue-500">
                {c("pre")} · {check.templateName} · {check.timeframe} · {check.session}
              </Link>
              <strong>{c(check.status)}</strong>
              {(check.failures.length > 0 || !check.completed) && (
                <div role="alert" className="text-amber-600 dark:text-amber-300">
                  {c("warning")} {check.failures.join(" · ")}{" "}
                  {!!check.missing?.length && c("missing") + " · " + check.missing.join(" · ")}
                </div>
              )}
              <Field label={c("reason")}>
                <textarea
                  className={textareaClass}
                  name="decisionReason"
                  maxLength={2000}
                  defaultValue={check.reason || ""}
                />
              </Field>
              <Link href="/journal#new-trade" className="text-blue-500">
                {c("detach")}
              </Link>
            </div>
          )}
          {accountId ? <input type="hidden" name="accountId" value={accountId} /> : null}
          <div className="mb-4 flex items-start gap-3 rounded-lg border border-blue-500/20 bg-blue-500/10 px-3 py-2 text-sm font-medium text-blue-100">
            <ListChecks className="mt-0.5 h-4 w-4 shrink-0 text-blue-300" />
            <span>
              {accountLabel
                ? language === "fa"
                  ? `این معامله برای حساب ${accountLabel} ثبت می‌شود.`
                  : `This trade will be saved to account ${accountLabel}.`
                : t("journal.manualTrade.checklistHint")}
            </span>
          </div>

          <div className="grid gap-3 md:grid-cols-4">
            <Field label={t("journal.tradeDetail.symbol")}>
              <datalist id="plan-symbols">
                {symbols.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
              <input
                key={contextKey}
                name="symbol"
                list="plan-symbols"
                defaultValue={check?.symbol || (symbols.length === 1 ? symbols[0] : "")}
                readOnly={!!check}
                required
                placeholder="XAUUSD"
                className={inputClass}
              />
            </Field>
            <Field label={t("journal.tradeDetail.side")}>
              {check && <input type="hidden" name="side" value={check.direction} />}
              <select
                key={contextKey}
                name="side"
                disabled={!!check}
                required
                defaultValue={check?.direction || (book?.direction === "SELL_ONLY" ? "SELL" : "BUY")}
                className={inputClass}
              >
                <option value="BUY">{t("journal.tradeDetail.buy")}</option>
                <option value="SELL">{t("journal.tradeDetail.sell")}</option>
              </select>
            </Field>
            <Field label={t("journal.tradeDetail.entryPrice")}>
              <input name="entryPrice" required type="number" step="any" className={inputClass} />
            </Field>
            <Field label={t("journal.tradeDetail.exitPrice")}>
              <input name="exitPrice" type="number" step="any" className={inputClass} />
            </Field>
            <Field label={t("journal.tradeDetail.stopLoss")}>
              <input name="stopLoss" type="number" step="any" className={inputClass} />
            </Field>
            <Field label={t("journal.tradeDetail.takeProfit")}>
              <input name="takeProfit" type="number" step="any" className={inputClass} />
            </Field>
            <Field label={t("journal.tradeDetail.lotSize")}>
              <input
                key={contextKey}
                defaultValue={(check?.strategySnapshot as Plan | null)?.plannedLots ?? ""}
                name="lotSize"
                type="number"
                step="any"
                className={inputClass}
              />
            </Field>
            <Field label={t("journal.tradeDetail.riskAmount")}>
              <input name="riskAmount" type="number" step="any" className={inputClass} />
            </Field>
            <Field label={language === "fa" ? "سود و زیان خالص طبق گزارش بروکر" : "Net P&L from broker"}>
              <input name="profitLoss" type="number" step="any" className={inputClass} />
            </Field>
            <Field label={t("journal.tradeDetail.entryTime")}>
              <input name="entryTime" required type="datetime-local" className={inputClass} />
            </Field>
            <Field label={t("journal.tradeDetail.exitTime")}>
              <input name="exitTime" type="datetime-local" className={inputClass} />
            </Field>
            <Field label={t("journal.tradeDetail.status")}>
              <select name="status" defaultValue="OPEN" className={inputClass}>
                <option value="OPEN">{t("journal.tradeDetail.open")}</option>
                <option value="CLOSED">{t("journal.tradeDetail.closed")}</option>
              </select>
            </Field>
            <Field label={t("journal.tradeDetail.setup")}>
              <input
                key={contextKey}
                defaultValue={plan?.setupRules?.split("\n")[0] || check?.playbookName || book?.name || ""}
                name="setup"
                placeholder="Order Block"
                className={inputClass}
              />
            </Field>
            <Field label={c("timeframe")}>
              <datalist id="plan-frames">
                {frames.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
              <input
                key={contextKey}
                name="timeframe"
                className={inputClass}
                list="plan-frames"
                defaultValue={check?.timeframe || (frames.length === 1 ? frames[0] : "")}
                readOnly={!!check}
              />
            </Field>
            <Field label={t("journal.tradeDetail.emotion")}>
              <input name="emotion" placeholder="Calm" className={inputClass} />
            </Field>
            <Field label={t("journal.tradeDetail.mistakes")}>
              <input name="mistakes" placeholder="None" className={inputClass} />
            </Field>
          </div>

          <div className="mt-3">
            <Field label={t("journal.tradeDetail.notes")}>
              <textarea name="notes" rows={3} className={textareaClass} />
            </Field>
          </div>

          <fieldset className="text-slate-200" disabled={saving}><PickChart value={chart} onChange={setChart}/></fieldset>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={toggleForm}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-800 px-4 text-sm font-semibold text-slate-300 hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
              {t("journal.tradeDetail.cancel")}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
            >
              {saving ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
              {saving ? t("journal.tradeDetail.saving") : t("journal.manualTrade.saveTrade")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
