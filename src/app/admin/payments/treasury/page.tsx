"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { AdminCard, EmptyState, ErrorState, LoadingState, TableWrap, formatDate, tableClass, tdClass, thClass } from "@/components/admin/AdminUI";
import { useLanguage } from "@/lib/language-context";

type Row = {
  address: string;
  index: number;
  destination: string | null;
  checkedAt: string | null;
  checkFailed: boolean;
  latestSweepTxid: string | null;
  balance: string | null;
  received: string | null;
  swept: string | null;
  paidFees: string | null;
  estimatedFee: string | null;
  sentElsewhere: boolean;
};

type Treasury = {
  destination: string | null;
  main: { balance: string | null } | null;
  revenue: string;
  ready: number;
  unresolved: number;
  totals: { addresses: number; checked: number; balance: string | null; received: string | null; swept: string | null; paidFees: string | null };
  rows: Row[];
  pagination: { totalPages: number };
};

const copy = {
  en: {
    payments: "Payments", refresh: "Refresh report", export: "Download sweep plan", main: "Main wallet", revenue: "Confirmed subscription revenue",
    received: "Received at invoice addresses", balance: "Invoice address balance", swept: "Sent to main wallet", paid: "Sweep fees paid",
    addresses: "Invoice addresses", address: "Receiving address", checked: "Last checked", fee: "Estimated network fee", status: "Sweep status", sweep: "Latest sweep",
    noRows: "No invoice addresses yet", loading: "Loading treasury", error: "Could not load the TRON treasury", unchecked: "Awaiting first check",
    failed: "Check unavailable", unknown: "Wallet needs verification", ready: "Ready to sweep", partial: "Partially swept", complete: "Swept",
    empty: "No funds", elsewhere: "Transfer to another address", previous: "Previous", next: "Next",
    note: "The sweep plan contains public transaction details. Sign on your own device. Fee estimates are in TRX before bandwidth or Energy credits.",
    incomplete: "Some addresses are awaiting a successful check. Balances and totals use the latest available checks.",
  },
  fa: {
    payments: "پرداخت‌ها", refresh: "به‌روزرسانی گزارش", export: "دانلود فایل تجمیع", main: "کیف پول اصلی", revenue: "درآمد اشتراک‌های تأییدشده",
    received: "دریافتی آدرس‌های فاکتور", balance: "موجودی آدرس‌های فاکتور", swept: "منتقل‌شده به کیف پول اصلی", paid: "کارمزد پرداخت‌شدهٔ تجمیع",
    addresses: "آدرس‌های فاکتور", address: "آدرس دریافت", checked: "آخرین بررسی", fee: "کارمزد برآوردی شبکه", status: "وضعیت تجمیع", sweep: "آخرین انتقال",
    noRows: "هنوز آدرس فاکتوری صادر نشده است", loading: "در حال دریافت گزارش خزانه", error: "دریافت گزارش خزانهٔ ترون انجام نشد", unchecked: "در انتظار نخستین بررسی",
    failed: "بررسی در دسترس نیست", unknown: "کیف پول نیاز به بررسی دارد", ready: "آمادهٔ تجمیع", partial: "بخشی تجمیع شده", complete: "تجمیع شده",
    empty: "بدون موجودی", elsewhere: "انتقال به آدرس دیگر", previous: "قبلی", next: "بعدی",
    note: "فایل تجمیع شامل اطلاعات عمومی تراکنش است. امضا را روی دستگاه خودتان انجام دهید. کارمزد برآوردی بر حسب TRX و پیش از کسر منابع شبکه است.",
    incomplete: "برخی آدرس‌ها در انتظار بررسی موفق‌اند. موجودی و مجموع‌ها براساس آخرین بررسی در دسترس نمایش داده می‌شوند.",
  },
};

function amount(value: string | null | undefined, currency = "USDT") {
  return value == null ? "—" : `${value} ${currency}`;
}

function rowStatus(row: Row, text: typeof copy.en) {
  if (row.checkFailed) return text.failed;
  if (!row.checkedAt) return text.unchecked;
  if (!row.destination) return text.unknown;
  if (row.sentElsewhere) return text.elsewhere;
  if (row.balance !== "0") return row.swept !== "0" ? text.partial : text.ready;
  return row.swept !== "0" ? text.complete : text.empty;
}

export default function TronTreasuryPage() {
  const { language } = useLanguage();
  const text = copy[language];
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<Treasury | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    setError(false);
    fetch(`/api/admin/payments/treasury?page=${page}`, { cache: "no-store", signal: request.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Treasury request failed");
        const result = await response.json() as Treasury;
        if (!request.signal.aborted) setData(result);
      })
      .catch(() => { if (!request.signal.aborted) setError(true); });
    return () => request.abort();
  }, [page, refresh]);

  if (error) return <ErrorState message={text.error} onRetry={() => setRefresh(value => value + 1)} />;
  if (!data) return <LoadingState label={text.loading} />;

  const metrics = [
    [text.revenue, amount(data.revenue)], [text.received, amount(data.totals.received)], [text.balance, amount(data.totals.balance)],
    [text.swept, amount(data.totals.swept)], [text.paid, amount(data.totals.paidFees, "TRX")],
  ];
  const columns = [text.address, text.balance, text.received, text.swept, text.fee, text.paid, text.status, text.checked];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between gap-2">
        <Button asChild variant="outline"><Link href="/admin/payments">{text.payments}</Link></Button>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setRefresh(value => value + 1)}>{text.refresh}</Button>
          {data.ready > 0
            ? <Button asChild><a href="/api/admin/payments/treasury?export=1" download>{text.export}</a></Button>
            : <Button disabled>{text.export}</Button>}
        </div>
      </div>
      <AdminCard>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">{text.main}</h2>
            <p dir="ltr" className="break-all font-mono text-sm">{data.destination ?? "—"}</p>
          </div>
          <p dir="ltr" className="text-lg font-semibold">{amount(data.main?.balance)}</p>
        </div>
        <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">{text.note}</p>
      </AdminCard>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {metrics.map(([label, value]) => (
          <AdminCard key={label}>
            <p className="text-sm text-slate-500 dark:text-slate-400">{label}</p>
            <p className="mt-2 text-lg font-semibold"><bdi>{value}</bdi></p>
          </AdminCard>
        ))}
      </div>
      <AdminCard>
        <h2 className="mb-2 font-semibold">{text.addresses} ({data.totals.checked}/{data.totals.addresses})</h2>
        {data.unresolved > 0 && <p className="mb-3 text-sm text-amber-700 dark:text-amber-300">{text.incomplete}</p>}
        {data.rows.length ? (
          <TableWrap>
            <table className={tableClass}>
              <thead><tr>{columns.map(column => <th key={column} className={thClass}>{column}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.rows.map(row => (
                  <tr key={row.address}>
                    <td className={tdClass}>
                      <a dir="ltr" className="font-mono text-xs underline" href={`https://tronscan.org/#/address/${row.address}`} target="_blank" rel="noreferrer">{row.address}</a>
                    </td>
                    <td className={tdClass}><bdi>{amount(row.balance)}</bdi></td>
                    <td className={tdClass}><bdi>{amount(row.received)}</bdi></td>
                    <td className={tdClass}><bdi>{amount(row.swept)}</bdi></td>
                    <td className={tdClass}><bdi>{amount(row.estimatedFee, "TRX")}</bdi></td>
                    <td className={tdClass}><bdi>{amount(row.paidFees, "TRX")}</bdi></td>
                    <td className={tdClass}>
                      <span>{rowStatus(row, text)}</span>
                      {row.latestSweepTxid && <a className="ms-2 underline" href={`https://tronscan.org/#/transaction/${row.latestSweepTxid}`} target="_blank" rel="noreferrer">{text.sweep}</a>}
                    </td>
                    <td className={tdClass}>{row.checkedAt ? formatDate(row.checkedAt) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : <EmptyState label={text.noRows} />}
        {data.pagination.totalPages > 1 && (
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" disabled={page === 1} onClick={() => setPage(value => value - 1)}>{text.previous}</Button>
            <Button variant="outline" disabled={page >= data.pagination.totalPages} onClick={() => setPage(value => value + 1)}>{text.next}</Button>
          </div>
        )}
      </AdminCard>
    </div>
  );
}
