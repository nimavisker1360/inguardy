"use client";

import { useState } from "react";
import {
  matchingSymbols,
  resolveBrokerSymbol,
  responseLanguageCodes,
  responseLanguages,
  symbolGroups,
  type ResponseLanguage,
} from "@/lib/ai-backtest/options";
import type { Settings } from "@/lib/ai-backtest/rules";
import { field, Field, muted, type Translate } from "./ui";

export function ResponseLanguageSelect({
  value,
  onChange,
  tx,
}: {
  value: ResponseLanguage;
  onChange: (value: ResponseLanguage) => void;
  tx: Translate;
}) {
  const label = tx("زبان پاسخ AI", "AI response language");
  return (
    <Field label={label}>
      <select
        aria-label={label}
        className={field}
        value={value}
        onChange={(event) => onChange(event.target.value as ResponseLanguage)}
      >
        <option value="auto">{tx("زبان استراتژی (خودکار)", "Strategy language (automatic)")}</option>
        {responseLanguageCodes.map((code) => (
          <option key={code} value={code} lang={code === "zh" ? "zh-Hans" : code}>
            {responseLanguages[code].label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function BacktestSymbolPicker({
  symbol,
  market,
  brokerSymbols,
  tx,
  onChange,
}: {
  symbol: string;
  market: Settings["market"];
  brokerSymbols: readonly string[];
  tx: Translate;
  onChange: (symbol: string, market: Settings["market"]) => void;
}) {
  const [custom, setCustom] = useState(false);
  const [choices, setChoices] = useState<string[]>([]);
  const options = symbolGroups.map((group) => ({
    ...group,
    options: group.symbols.map((preset) => {
      const symbol = resolveBrokerSymbol(preset, brokerSymbols);
      const label = preset.label ?? preset.symbol;
      return {
        matches: matchingSymbols(preset, brokerSymbols),
        key: `preset:${preset.symbol}`,
        symbol,
        label: symbol === preset.symbol ? label : `${label} · ${symbol}`,
      };
    }),
  }));
  const presets = options.flatMap((group) => group.options.map((option) => ({ ...option, market: group.market })));
  const catalogSymbols = new Set(presets.map((option) => option.symbol));
  const extraBrokerSymbols = [...new Set(brokerSymbols)].filter((value) => !catalogSymbols.has(value));
  const matching = presets.find((option) => option.symbol === symbol && option.market === market);
  const selected = custom
    ? "custom"
    : (matching?.key ?? (extraBrokerSymbols.includes(symbol) ? `broker:${symbol}` : "custom"));
  const label = tx("نماد", "Symbol");

  return (
    <div className="min-w-0">
      <Field label={label}>
        <select
          aria-label={label}
          className={field}
          value={selected}
          onChange={(event) => {
            const choice = event.target.value;
            setCustom(choice === "custom");
            const preset = presets.find((option) => option.key === choice);
            setChoices(preset && preset.matches.length > 1 ? preset.matches : []);
            if (preset) onChange(preset.matches.length > 1 ? "" : preset.symbol, preset.market);
            else if (choice.startsWith("broker:")) onChange(choice.slice(7), market);
          }}
        >
          {options.map((group) => (
            <optgroup key={group.title} label={tx(group.titleFa, group.title)}>
              {group.options.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </optgroup>
          ))}
          {extraBrokerSymbols.length > 0 && (
            <optgroup label={tx("نمادهای دیگر حساب MT5", "More MT5 account symbols")}>
              {extraBrokerSymbols.map((value) => (
                <option key={value} value={`broker:${value}`}>
                  {value}
                </option>
              ))}
            </optgroup>
          )}
          <option value="custom">{tx("نماد سفارشی", "Custom symbol")}</option>
        </select>
      </Field>
      {choices.length > 1 && !symbol ? (
        <Field label={tx("تطابق چندگانه، نماد دقیق را مشخص کنید", "Multiple matches · choose the exact symbol")}>
          <select
            value=""
            className={field}
            onChange={(e) => {
              onChange(e.target.value, market);
              setChoices([]);
            }}
          >
            <option value="">—</option>
            {choices.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
      ) : (
        selected === "custom" && (
          <Field label={tx("نماد سفارشی", "Custom symbol")}>
            <input
              className={field}
              dir="ltr"
              value={symbol}
              maxLength={48}
              onChange={(event) => onChange(event.target.value, market)}
            />
          </Field>
        )
      )}
      {brokerSymbols.length > 0 && (
        <p className={`${muted} mt-1 text-xs`}>
          {tx("برای دادهٔ MT5، نماد دقیق بروکر را انتخاب کنید.", "For MT5 history, use the exact broker symbol.")}
        </p>
      )}
    </div>
  );
}
