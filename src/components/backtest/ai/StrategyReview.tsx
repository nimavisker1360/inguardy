import { definitions, type Feature } from "@/lib/ai-backtest/features";
import { Plus, Trash2 } from "lucide-react";
import { kinds, frames, type Expression, type Operand, type Strategy } from "@/lib/ai-backtest/rules";
import { button, field, Field, muted, Numeric, type Translate } from "./ui";

const defaultClause = (): Expression[number][number] => ({
  left: { type: "close" },
  operator: "greaterThan",
  right: { type: "value", value: 0 },
});

function OperandField({
  value,
  onChange,
  indicators,
  label,
  tx,
}: {
  value: Operand;
  onChange: (value: Operand) => void;
  indicators: Strategy["indicators"];
  label: string;
  tx: Translate;
}) {
  const selected = value.type === "indicator" ? `id:${value.id}` : value.type;
  return (
    <div className="min-w-0">
      <select
        className={field}
        aria-label={label}
        value={selected}
        onChange={(event) => {
          const option = event.target.value;
          if (option === "close") onChange({ type: "close" });
          else if (option === "value") onChange({ type: "value", value: 0 });
          else onChange({ type: "indicator", id: option.slice(3) });
        }}
      >
        <option value="close">{tx("قیمت بسته‌شدن", "Close")}</option>
        <option value="value">{tx("عدد ثابت", "Number")}</option>
        {value.type === "indicator" && !indicators.some((item) => item.id === value.id) && (
          <option value={selected}>{value.id}</option>
        )}
        {indicators.map((item, index) => (
          <option key={index} value={`id:${item.id}`}>
            {item.id} ({item.kind} {item.period})
          </option>
        ))}
      </select>
      {value.type === "value" && (
        <input
          aria-label={`${label} ${tx("عدد", "number")}`}
          type="number"
          step="any"
          className={field}
          dir="ltr"
          value={value.value}
          onChange={(event) => onChange({ type: "value", value: Number(event.target.value) })}
        />
      )}
    </div>
  );
}

function ConditionEditor({
  title,
  expression,
  update,
  indicators,
  tx,
}: {
  title: string;
  expression: Expression;
  update: (value: Expression) => void;
  indicators: Strategy["indicators"];
  tx: Translate;
}) {
  return (
    <fieldset className="min-w-0 space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      {expression.length === 0 && <p className={muted}>{tx("غیرفعال", "Disabled")}</p>}
      {expression.map((group, groupIndex) => (
        <div key={groupIndex} className="space-y-2 rounded-lg bg-slate-50 p-2 dark:bg-slate-900/70">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold">
            <span>
              {groupIndex ? tx("یا گروه", "OR group") : tx("گروه", "Group")} {groupIndex + 1}
            </span>
            <button
              type="button"
              className={button}
              aria-label={tx("حذف گروه", "Remove group")}
              onClick={() => update(expression.filter((_, index) => index !== groupIndex))}
            >
              <Trash2 size={14} />
            </button>
          </div>
          {group.map((condition, index) => {
            const replace = (patch: Partial<typeof condition>) =>
              update(
                expression.map((items, g) =>
                  g !== groupIndex ? items : items.map((item, i) => (i === index ? { ...item, ...patch } : item)),
                ),
              );
            return (
              <div
                key={index}
                className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
              >
                <OperandField
                  value={condition.left}
                  onChange={(left) => replace({ left })}
                  indicators={indicators}
                  label={`${title} · ${tx("سمت اول", "Left")} ${index + 1}`}
                  tx={tx}
                />
                <select
                  aria-label={`${title} · ${tx("عملگر", "Operator")} ${index + 1}`}
                  className={field}
                  value={condition.operator}
                  onChange={(event) => replace({ operator: event.target.value as typeof condition.operator })}
                >
                  <option value="greaterThan">{tx("بزرگ‌تر از", "Greater than")}</option>
                  <option value="lessThan">{tx("کوچک‌تر از", "Less than")}</option>
                  <option value="crossesAbove">{tx("عبور به بالا", "Crosses above")}</option>
                  <option value="crossesBelow">{tx("عبور به پایین", "Crosses below")}</option>
                </select>
                <div className="col-span-2 row-start-2 sm:col-span-1 sm:row-auto">
                  <OperandField
                    value={condition.right}
                    onChange={(right) => replace({ right })}
                    indicators={indicators}
                    label={`${title} · ${tx("سمت دوم", "Right")} ${index + 1}`}
                    tx={tx}
                  />
                </div>
                <button
                  type="button"
                  className={`${button} mt-1.5`}
                  aria-label={tx("حذف شرط", "Remove condition")}
                  onClick={() => {
                    const next = expression
                      .map((items, g) => (g === groupIndex ? items.filter((_, i) => i !== index) : items))
                      .filter((items) => items.length);
                    update(next);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            className={button}
            disabled={group.length >= 8}
            onClick={() =>
              update(expression.map((items, index) => (index === groupIndex ? [...items, defaultClause()] : items)))
            }
          >
            <Plus size={14} />
            {tx("افزودن شرط «و»", "Add AND condition")}
          </button>
        </div>
      ))}
      <button
        type="button"
        className={button}
        disabled={expression.length >= 8}
        onClick={() => update([...expression, [defaultClause()]])}
      >
        <Plus size={14} />
        {expression.length ? tx("افزودن گروه «یا»", "Add OR group") : tx("افزودن شرط", "Add condition")}
      </button>
    </fieldset>
  );
}

type Level = NonNullable<Strategy["takeProfit"]>;
function DistanceEditor({
  value,
  change,
  isTarget,
  indicators,
  tx,
}: {
  value: Level;
  change: (level: Level) => void;
  isTarget?: boolean;
  indicators: Strategy["indicators"];
  tx: Translate;
}) {
  const units = [
    ["price", tx("فاصلهٔ قیمت", "Price distance")],
    ["percent", "%"],
    ["pip", "pip"],
    ["point", "point"],
    ["tick", "tick"],
    ["atr", "ATR"],
    ...(isTarget ? [["R", "R"]] : []),
  ];
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Field label={tx("واحد", "Unit")}>
        <select
          className={field}
          value={value.unit}
          onChange={(event) => {
            const unit = event.target.value as Level["unit"];
            change(
              unit === "atr"
                ? { unit, value: value.value, indicator: indicators.find((item) => item.kind === "ATR")?.id ?? "atr" }
                : { unit, value: value.value },
            );
          }}
        >
          {units.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Numeric
        label={tx("مقدار", "Amount")}
        value={value.value}
        onChange={(number) => change({ ...value, value: number ?? 0 })}
      />
      {value.unit === "atr" && (
        <Field label={tx("اندیکاتور ATR", "ATR indicator")}>
          <select
            className={field}
            value={value.indicator}
            onChange={(event) => change({ ...value, indicator: event.target.value })}
          >
            {!indicators.some((item) => item.kind === "ATR" && item.id === value.indicator) && (
              <option value={value.indicator}>{value.indicator}</option>
            )}
            {indicators
              .filter((item) => item.kind === "ATR")
              .map((item, index) => (
                <option key={index} value={item.id}>
                  {item.id}
                </option>
              ))}
          </select>
        </Field>
      )}
    </div>
  );
}

export function StrategyReview({
  strategy,
  update,
  tx,
}: {
  strategy: Strategy;
  update: (next: Strategy) => void;
  tx: Translate;
}) {
  const patch = (change: Partial<Strategy>) => update({ ...strategy, ...change });
  const editIndicator = (index: number, change: Partial<Strategy["indicators"][number]>) =>
    patch({ indicators: strategy.indicators.map((item, i) => (i === index ? { ...item, ...change } : item)) });
  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-semibold">{tx("اندیکاتورها", "Indicators")}</h3>
        <p className={`${muted} mb-2`}>
          {tx(
            "بازهٔ بالاتر پس از بسته‌شدن کندل مصرف می‌شود.",
            "Higher-timeframe values become available after their candle closes.",
          )}
        </p>
        {strategy.indicators.map((item, index) => (
          <div key={index} className="mb-2 grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]">
            <Field label={tx("شناسه", "ID")}>
              <input
                className={field}
                dir="ltr"
                value={item.id}
                maxLength={24}
                onChange={(event) => editIndicator(index, { id: event.target.value })}
              />
            </Field>
            <Field label={tx("نوع", "Type")}>
              <select
                className={field}
                value={item.kind}
                onChange={(event) => editIndicator(index, { kind: event.target.value as typeof item.kind })}
              >
                {kinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {kind}
                  </option>
                ))}
              </select>
            </Field>
            <Numeric
              label={tx("دوره", "Period")}
              value={item.period}
              min={2}
              max={200}
              onChange={(period) => editIndicator(index, { period: period ?? 0 })}
            />
            <Field label={tx("تایم‌فریم", "Timeframe")}>
              <select
                className={field}
                value={item.timeframe ?? ""}
                onChange={(event) =>
                  editIndicator(index, { timeframe: (event.target.value as typeof item.timeframe) || null })
                }
              >
                <option value="">{tx("چارت", "Chart")}</option>
                {frames.map((frame) => (
                  <option key={frame}>{frame}</option>
                ))}
              </select>
            </Field>
            <button
              type="button"
              aria-label={tx("حذف اندیکاتور", "Remove indicator")}
              className={button}
              onClick={() => patch({ indicators: strategy.indicators.filter((_, i) => i !== index) })}
            >
              <Trash2 size={15} />
            </button>
            {item.kind in definitions && (
              <p className={muted + " col-span-full"}>{definitions[item.kind as Feature]}</p>
            )}
          </div>
        ))}
        <button
          type="button"
          className={button}
          disabled={strategy.indicators.length >= 12}
          onClick={() => {
            const id = Array.from({ length: 13 }, (_, i) => `indicator${i + 1}`).find(
              (name) => !strategy.indicators.some((item) => item.id === name),
            )!;
            patch({ indicators: [...strategy.indicators, { id, kind: "EMA", period: 20, timeframe: null }] });
          }}
        >
          <Plus size={15} />
          {tx("افزودن اندیکاتور", "Add indicator")}
        </button>
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        <ConditionEditor
          title={tx("ورود خرید", "Long entry")}
          expression={strategy.longEntry}
          update={(longEntry) => patch({ longEntry })}
          indicators={strategy.indicators}
          tx={tx}
        />
        <ConditionEditor
          title={tx("ورود فروش", "Short entry")}
          expression={strategy.shortEntry}
          update={(shortEntry) => patch({ shortEntry })}
          indicators={strategy.indicators}
          tx={tx}
        />
        <ConditionEditor
          title={tx("خروج خرید", "Long exit")}
          expression={strategy.exitRules.long}
          update={(long) => patch({ exitRules: { ...strategy.exitRules, long } })}
          indicators={strategy.indicators}
          tx={tx}
        />
        <ConditionEditor
          title={tx("خروج فروش", "Short exit")}
          expression={strategy.exitRules.short}
          update={(short) => patch({ exitRules: { ...strategy.exitRules, short } })}
          indicators={strategy.indicators}
          tx={tx}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <fieldset className="min-w-0 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
          <legend className="px-1 text-sm font-semibold">{tx("استاپ", "Stop loss")}</legend>
          <DistanceEditor
            value={strategy.stopLoss}
            change={(stopLoss) => {
              if (stopLoss.unit !== "R") patch({ stopLoss });
            }}
            indicators={strategy.indicators}
            tx={tx}
          />
        </fieldset>
        <fieldset className="min-w-0 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
          <legend className="px-1 text-sm font-semibold">{tx("تارگت", "Take profit")}</legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!!strategy.takeProfit}
              onChange={(event) => patch({ takeProfit: event.target.checked ? { unit: "R", value: 2 } : null })}
            />
            {tx("تارگت فعال", "Enable target")}
          </label>
          {strategy.takeProfit && (
            <DistanceEditor
              value={strategy.takeProfit}
              change={(takeProfit) => patch({ takeProfit })}
              isTarget
              indicators={strategy.indicators}
              tx={tx}
            />
          )}
        </fieldset>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tx("اندازهٔ موقعیت", "Position sizing")}>
          <select
            className={field}
            value={strategy.positionSizing.type}
            onChange={(event) =>
              patch({
                positionSizing:
                  event.target.value === "fixedLots"
                    ? { type: "fixedLots", value: 0.01 }
                    : { type: "percentRisk", value: 1, basis: "balance" },
              })
            }
          >
            <option value="fixedLots">{tx("لات ثابت", "Fixed lots")}</option>
            <option value="percentRisk">{tx("درصد ریسک", "Risk percentage")}</option>
          </select>
        </Field>
        <Numeric
          label={strategy.positionSizing.type === "fixedLots" ? tx("لات", "Lots") : tx("درصد ریسک", "Risk %")}
          value={strategy.positionSizing.value}
          onChange={(value) => patch({ positionSizing: { ...strategy.positionSizing, value: value ?? 0 } })}
        />
        {strategy.positionSizing.type === "percentRisk" && (
          <Field label={tx("مبنای ریسک", "Risk basis")}>
            <select
              className={field}
              value={strategy.positionSizing.basis}
              onChange={(event) =>
                patch({
                  positionSizing: {
                    type: "percentRisk",
                    value: strategy.positionSizing.value,
                    basis: event.target.value as "balance" | "equity",
                  },
                })
              }
            >
              <option value="balance">Balance</option>
              <option value="equity">Equity</option>
            </select>
          </Field>
        )}
        <Numeric
          label={tx("سقف معاملات روزانه", "Daily entry limit")}
          value={strategy.maxTradesPerDay}
          min={1}
          max={100}
          onChange={(maxTradesPerDay) => patch({ maxTradesPerDay: maxTradesPerDay ?? 0 })}
        />
        <Field label={tx("منطقهٔ زمانی قوانین", "Rule timezone")}>
          <input
            dir="ltr"
            className={field}
            value={strategy.timezone}
            onChange={(event) => patch({ timezone: event.target.value })}
            placeholder="Europe/London"
          />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={strategy.allowSameOpenReentry}
          onChange={(event) => patch({ allowSameOpenReentry: event.target.checked })}
        />
        {tx(
          "اجازهٔ ورود جدید هم‌زمان با خروج مبتنی بر سیگنال",
          "Allow a new entry at the same open as a signal-based exit",
        )}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={!!strategy.session}
          onChange={(event) =>
            patch({ session: event.target.checked ? { start: "08:00", end: "17:00", closeAtEnd: false } : null })
          }
        />
        {tx("محدودیت سشن", "Restrict to a session")}
      </label>
      {strategy.session && (
        <div className="grid items-end gap-3 sm:grid-cols-2">
          <Field label={tx("شروع سشن", "Session start")}>
            <input
              type="time"
              dir="ltr"
              className={field}
              value={strategy.session.start}
              onChange={(event) => patch({ session: { ...strategy.session!, start: event.target.value } })}
            />
          </Field>
          <Field label={tx("پایان سشن", "Session end")}>
            <input
              type="time"
              dir="ltr"
              className={field}
              value={strategy.session.end}
              onChange={(event) => patch({ session: { ...strategy.session!, end: event.target.value } })}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={strategy.session.closeAtEnd}
              onChange={(event) => patch({ session: { ...strategy.session!, closeAtEnd: event.target.checked } })}
            />
            {tx("بستن موقعیت در پایان سشن", "Close positions at session end")}
          </label>
        </div>
      )}
    </div>
  );
}
