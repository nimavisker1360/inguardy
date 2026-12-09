"use client";

import { useState } from "react";
import { GraduationCap } from "lucide-react";
import { marketTopics, type MarketTopic } from "@/lib/market-intelligence/education";
import { type VerifiedSource } from "@/lib/market-intelligence/types";
import { Loading, Panel, SourceBadge, activeControl, control, muted, number, useMarketLanguage } from "./shared";

type Result = { answer?: string; frame?: string; summary?: { source: VerifiedSource; volatility: { atr: number; change: number } | null; close?: number } | null };

export function MarketEducation({ scenario }: { scenario?: string }) {
  const { language, tr } = useMarketLanguage();
  const [topic, setTopic] = useState<MarketTopic>("orderBook");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState(false);

  async function ask(mode: "topic" | "verified" | "scenario") {
    setLoading(true);
    setError(false);
    setResult(undefined);
    try {
      const query = new URLSearchParams({ language, ...(mode === "scenario" && scenario ? { scenario } : mode === "verified" ? { verified: "1" } : { topic }) });
      const response = await fetch("/api/market-intelligence/education?" + query);
      if (!response.ok) throw new Error();
      setResult(await response.json());
    } catch { setError(true); }
    finally { setLoading(false); }
  }

  return <div className="market-workspace">
    <Panel title={tr("Inguardy AI · Market education", "هوش مصنوعی اینگاردی · آموزش بازار")} aside={<GraduationCap size={17} aria-hidden="true" />}>
      <div className="flex flex-wrap items-center gap-2 p-3">
        {!scenario && <><select className={control} aria-label={tr("Market concept", "مفهوم بازار")} value={topic} onChange={event => setTopic(event.target.value as MarketTopic)}>
          {Object.entries(marketTopics).map(([key, item]) => <option key={key} value={key}>{tr(item.label, item.fa)}</option>)}
        </select><button type="button" disabled={loading} className={control + " " + activeControl} onClick={() => void ask("topic")}>{tr("Explain concept", "توضیح مفهوم")}</button>
          <button type="button" disabled={loading} className={control} onClick={() => void ask("verified")}>{tr("Summarize verified prices", "خلاصهٔ قیمت‌های تأییدشده")}</button></>}
        {scenario && <button type="button" disabled={loading} className={control + " " + activeControl} onClick={() => void ask("scenario")}>{tr("Explain this simulation", "توضیح شبیه‌سازی")}</button>}
      </div>
      {loading && <Loading />}
      {error && <p role="alert" className="px-4 pb-3 text-sm">{tr("An explanation is unavailable at the moment.", "توضیح در حال حاضر در دسترس نیست.")}</p>}
      {result && <div role="status" className={`space-y-2 border-t border-[var(--mi-border)] p-4 text-sm leading-6 ${muted}`}>
        {result.answer ?? (result.summary ? <>
          <SourceBadge source={result.summary.source} /> <strong>{result.summary.source.instrument} · {result.frame}</strong>
          <p>{tr("Last recorded close", "آخرین قیمت پایانی ثبت‌شده")} {number(result.summary.close)} · {tr("ATR", "نوسان ATR")} {number(result.summary.volatility?.atr)} · {new Date(result.summary.source.timestamp).toISOString()}</p>
          <p>{tr("Data provided by Twelve Data", "داده از Twelve Data")} · <a className="underline" href="https://twelvedata.com" target="_blank" rel="noopener">Twelve Data</a></p>
        </> : tr("Verified observations are unavailable.", "مشاهدات تأییدشده در دسترس نیست."))}
      </div>}
    </Panel>
  </div>;
}
