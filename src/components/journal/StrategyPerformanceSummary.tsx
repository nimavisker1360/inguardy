"use client";

import { displayRR } from "@/lib/risk-reward";
import { useLanguage } from "@/lib/language-context";
import { cn } from "@/lib/utils";
import type { StrategyAnalyticsDto } from "@/types/playbooks";

function formatNumber(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "N/A";
  }

  return value.toLocaleString("en-US", {
    maximumFractionDigits: digits,
  });
}

function valueTone(value: number | null | undefined) {
  const number = Number(value || 0);
  return cn(number > 0 && "text-emerald-300", number < 0 && "text-red-300");
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-[#111827] p-3">
      <div className="text-xs font-medium uppercase text-slate-400">{label}</div>
      <div className={cn("mt-1 text-sm font-semibold text-white", tone)}>{value}</div>
    </div>
  );
}

export function StrategyPerformanceSummary({
  analytics,
  compact = false,
}: {
  analytics: StrategyAnalyticsDto | undefined;
  compact?: boolean;
}) {
  const { t } = useLanguage();
  const data = analytics;
  if (!data) return null;
  const money = (n: number) =>
    data.currency ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) + " " + data.currency : "N/A";
  const discipline = (
    <Metric
      label={t("journal.checks.disciplineRate") + " · " + (data.disciplineCount || 0)}
      value={data.discipline == null ? "N/A" : formatNumber(data.discipline, 1) + "%"}
    />
  );
  if (!data.measuredCount)
    return (
      <div className="inset">
        {discipline}
        {t("journal.analytics.totalTrades")} · {data.totalTrades} · {t("journal.analytics.netPnl")} · N/A
      </div>
    );
  return (
    <div className={cn("grid gap-3", compact ? "grid-cols-2" : "sm:grid-cols-2 xl:grid-cols-4")}>
      {discipline}
      <Metric label={t("journal.analytics.totalTrades")} value={formatNumber(data.totalTrades, 0)} />
      <Metric
        label={t("journal.analytics.winRate")}
        value={`${formatNumber(data.winRate, 1)}%`}
        tone="text-emerald-300"
      />
      <Metric
        label={t("journal.analytics.netPnl")}
        value={money(data.netPnl)}
        tone={valueTone(data.netPnl)}
      />
      <Metric
        label={t("journal.analytics.profitFactor")}
        value={data.currency && data.lossRate ? formatNumber(data.profitFactor, 2) : "N/A"}
      />
      <Metric
        label={t("journal.playbooks.compliance")}
        value={data.compliance == null ? "N/A" : formatNumber(data.compliance, 1) + "%"}
      />
      {!compact ? (
        <>
          <Metric label={t("journal.analytics.lossRate")} value={`${formatNumber(data.lossRate, 1)}%`} />
          <Metric
            label={t("journal.analytics.averageWin")}
            value={data.winRate ? money(data.averageWin) : "N/A"}
            tone="text-emerald-300"
          />
          <Metric
            label={t("journal.analytics.averageLoss")}
            value={data.lossRate ? money(data.averageLoss) : "N/A"}
            tone="text-red-300"
          />
          <Metric
            label={t("journal.analytics.averageRr")}
            value={displayRR(data.averageRR)}
          />
          <Metric
            label={t("journal.analytics.bestTrade")}
            value={data.bestTrade ? money(data.bestTrade.pnl) : "N/A"}
            tone="text-emerald-300"
          />
          <Metric
            label={t("journal.analytics.worstTrade")}
            value={data.worstTrade ? money(data.worstTrade.pnl) : "N/A"}
            tone="text-red-300"
          />
        </>
      ) : null}
    </div>
  );
}
