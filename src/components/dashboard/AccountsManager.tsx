"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Edit, Eye, Plus, Trash2 } from "lucide-react";
import { AccountJournalConnectionPanel } from "@/components/dashboard/AccountJournalConnectionPanel";
import { Mt5DirectConnectionPanel } from "@/components/dashboard/Mt5DirectConnectionPanel";
import { CtraderDirectConnectionPanel } from "@/components/dashboard/CtraderDirectConnectionPanel";
import { TradeLockerConnectionPanel } from "@/components/dashboard/TradeLockerConnectionPanel";
import { TradingAccountForm } from "@/components/dashboard/TradingAccountForm";
import { useLanguage } from "@/lib/language-context";
import { marketPath } from "@/lib/market-intelligence/types";
import {
  formatMoney,
  type ApiResult,
  type TradingAccountDto,
} from "@/components/dashboard/types";

export function AccountsManager({
  initialAccounts,
  journalAccess,
  showLiquidityRadar,
}: {
  userId?: string;
  initialAccounts: TradingAccountDto[];
  showLiquidityRadar: boolean;
  journalAccess: {
    canUseJournal: boolean;
    status: string;
    message: string | null;
  };
}) {
  const [accounts, setAccounts] = useState<TradingAccountDto[]>(initialAccounts);
  const [editingAccount, setEditingAccount] = useState<TradingAccountDto | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [message, setMessage] = useState("");
  const [messageKind, setMessageKind] = useState<"error" | "success">("error");
  const [connectedAccountId, setConnectedAccountId] = useState<string | null>(null);
  const router = useRouter();
  const { language, t } = useLanguage();

  const loadAccounts = useCallback(async () => {
    const response = await fetch("/api/trading-accounts");
    const json = (await response.json()) as ApiResult<TradingAccountDto[]>;
    setAccounts(json.data || []);
  }, []);

  useEffect(() => {
    const parameters = new URLSearchParams(window.location.search);
    const ctrader = parameters.get("ctrader");
    if (ctrader === "connected") {
      const added = Number(parameters.get("added") || 0);
      const reconnected = Number(parameters.get("reconnected") || 0);
      const accountId = parameters.get("accountId");
      setConnectedAccountId(initialAccounts.some((account) => account.id === accountId) ? accountId : null);
      setMessageKind("success");
      if (added > 0) {
        setMessage(language === "fa"
          ? `${added} حساب جدید cTrader اضافه شد. همگام‌سازی اولیه به‌زودی شروع می‌شود.`
          : `${added} new cTrader account${added === 1 ? "" : "s"} added. Initial sync will begin shortly.`);
      } else if (reconnected > 0) {
        setMessage(language === "fa"
          ? `اتصال ${reconnected} حساب cTrader برقرار شد.`
          : `${reconnected} cTrader account${reconnected === 1 ? "" : "s"} reconnected.`);
      } else {
        setMessage(language === "fa"
          ? "حساب‌های انتخاب‌شده از قبل متصل هستند. برای افزودن حسابی با شناسهٔ دیگر، در صفحهٔ cTrader وارد همان شناسه شوید."
          : "The selected accounts are already connected. To add an account under a different cTrader ID, sign in with that ID on the cTrader page.");
      }
    } else if (ctrader === "error") {
      setMessageKind("error");
      setMessage(parameters.get("message") || (language === "fa" ? "اتصال cTrader ناموفق بود." : "cTrader connection failed."));
    }
    if (ctrader) {
      parameters.delete("ctrader");
      parameters.delete("added");
      parameters.delete("reconnected");
      parameters.delete("accountId");
      parameters.delete("message");
      const query = parameters.toString();
      window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    }
  }, [initialAccounts, language]);

  async function saveAccount(payload: Record<string, string | undefined>) {
    const isEditing = Boolean(editingAccount);
    const response = await fetch(
      isEditing
        ? `/api/trading-accounts/${editingAccount?.id}`
        : "/api/trading-accounts",
      {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    const json = (await response.json()) as ApiResult<TradingAccountDto>;

    if (!json.success) {
      setMessageKind("error");
      setMessage(json.message || t("dashboard.accounts.saveFailed"));
      return;
    }

    setMessage("");
    setShowForm(false);
    setEditingAccount(null);
    await loadAccounts();
  }

  async function deleteAccount(account: TradingAccountDto) {
    const response = await fetch(
      `/api/trading-accounts/${account.id}`,
      { method: "DELETE" }
    );
    const json = (await response.json()) as ApiResult<unknown>;

    if (!json.success) {
      setMessageKind("error");
      setMessage(json.message || t("dashboard.accounts.deleteFailed"));
      return;
    }

    await loadAccounts();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-2xl font-semibold text-white">{t("dashboard.accounts.title")}</h2>
          <p className="mt-1 text-sm text-slate-400">
            {t("dashboard.accounts.subtitle")}
          </p>
        </div>
        <Link
          href="/dashboard/accounts/new"
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-blue-500"
        >
          <Plus className="h-4 w-4" />
          {t("dashboard.accounts.create")}
        </Link>
      </div>

      {showLiquidityRadar && <p className="text-sm text-slate-400">
        {language === "fa" ? "اتصال مستقیم MT5 معاملات را همگام می‌کند. برای بررسی قیمت و عمق کارگزار، نمادی از دیده‌بان بازار پایانه را در " : "A direct MT5 connection syncs trades. To check broker prices and depth, choose a terminal Market Watch symbol in "}
        <Link href={marketPath + "/liquidity-radar"} className="font-semibold text-blue-300 underline underline-offset-2">
          {language === "fa" ? "رادار نقدینگی" : "Liquidity Radar"}
        </Link>{language === "fa" ? " انتخاب کنید." : "."}
      </p>}

      {message ? (
        <div role={messageKind === "success" ? "status" : "alert"} className={messageKind === "success"
          ? "rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200"
          : "rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"}>
          {message}
          {messageKind === "success" && connectedAccountId ? (
            <Link
              href={`/dashboard?accountId=${encodeURIComponent(connectedAccountId)}`}
              className="ms-3 font-semibold underline underline-offset-2"
            >
              {language === "fa" ? "نمایش در داشبورد" : "View in dashboard"}
            </Link>
          ) : null}
        </div>
      ) : null}

      {showForm ? (
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 shadow-sm">
          <h3 className="mb-4 text-lg font-semibold text-white">
            {editingAccount ? t("dashboard.accounts.edit") : t("dashboard.accounts.create")}
          </h3>
          <TradingAccountForm
            account={editingAccount}
            onSubmit={saveAccount}
            onCancel={() => {
              setShowForm(false);
              setEditingAccount(null);
            }}
          />
        </div>
      ) : null}

      <div className="grid gap-3">
        {accounts.map((account) => (
          <div
            key={account.id}
            className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-white">{account.name}</h3>
                <p className="mt-1 text-sm text-slate-400">
                  {account.broker || t("dashboard.accounts.noBroker")} / {account.platform || t("dashboard.accounts.noPlatform")}
                </p>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Link
                  href={`/journal?accountId=${encodeURIComponent(account.id)}`}
                  className="inline-flex h-8 items-center justify-center gap-2 rounded-xl border border-blue-500/30 px-3 text-xs font-semibold text-blue-100 hover:bg-blue-500/10"
                  aria-label={
                    language === "fa"
                      ? `نمایش معاملات حساب ${account.mt5AccountNumber || account.name}`
                      : `View trades for account ${account.mt5AccountNumber || account.name}`
                  }
                  title={
                    language === "fa"
                      ? `نمایش معاملات حساب ${account.mt5AccountNumber || account.name}`
                      : `View trades for account ${account.mt5AccountNumber || account.name}`
                  }
                >
                  <Eye className="h-4 w-4" />
                  {language === "fa" ? "معاملات" : "Trades"}
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setEditingAccount(account);
                    setShowForm(true);
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-800 text-slate-300 hover:bg-slate-800"
                  aria-label={t("dashboard.accounts.editAccount")}
                  title={t("dashboard.accounts.editAccount")}
                >
                  <Edit className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => deleteAccount(account)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-red-500/30 text-red-200 hover:bg-red-500/10"
                  aria-label={t("dashboard.accounts.deleteAccount")}
                  title={t("dashboard.accounts.deleteAccount")}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-xl border border-slate-800 bg-[#111827] p-3">
                <div className="text-xs uppercase text-slate-400">{t("dashboard.accounts.balance")}</div>
                <div className="mt-1 font-semibold text-white">
                  {formatMoney(account.balance, account.currency)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#111827] p-3">
                <div className="text-xs uppercase text-slate-400">{t("dashboard.accounts.currency")}</div>
                <div className="mt-1 font-semibold text-white">{account.currency}</div>
              </div>
            </div>
            {account.ingestionMode === "DIRECT_TRADELOCKER" || account.tradeLockerConnection ? (
              <TradeLockerConnectionPanel
                account={account}
                onChanged={loadAccounts}
                onReconnect={() => {
                  router.push("/dashboard/accounts/new?platform=tradelocker");
                }}
              />
            ) : account.ingestionMode === "DIRECT_CTRADER" || account.ctraderConnection ? (
              <CtraderDirectConnectionPanel account={account} onChanged={loadAccounts} />
            ) : account.ingestionMode === "DIRECT_MT5" || account.directConnection ? (
              <Mt5DirectConnectionPanel account={account} onChanged={loadAccounts} />
            ) : (
              <AccountJournalConnectionPanel
                account={account}
                journalAccess={journalAccess}
              />
            )}
          </div>
        ))}
      </div>
      {accounts.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] px-4 py-12 text-center text-sm text-slate-400">
          {t("dashboard.accounts.empty")}
        </div>
      ) : null}
    </div>
  );
}
