import {distanceLabel} from "@/lib/playbooks/blueprint";
import { definitions, type Feature } from "@/lib/ai-backtest/features";
import type { Expression, Operand, Strategy, Settings } from "@/lib/ai-backtest/rules";
import { button, type Translate } from "./ui";

export function describeExpression(expr: Expression, strategy: Strategy) {
  const name = (op: Operand) => {
    if (op.type === "close") return "Close";
    if (op.type === "value") return String(op.value);
    const ind = strategy.indicators.find((i) => i.id === op.id);
    return ind ? [ind.kind, ind.period, ind.timeframe].filter(Boolean).join(" ") : op.id;
  };
  return expr
    .map((group) =>
      group
        .map((c) => [name(c.left), c.operator.replace(/[A-Z]/g, (m) => " " + m.toLowerCase()), name(c.right)].join(" "))
        .join(" AND "),
    )
    .join(" OR ");
}
export function RuleSummary({ strategy: s, settings, tx }: { strategy: Strategy; settings: Settings; tx: Translate }) {
  const distance = (d: Strategy["takeProfit"]) =>
    distanceLabel(d) ?? "—";
  const ratio =
    s.takeProfit?.unit === "R"
      ? s.takeProfit.value
      : s.takeProfit?.unit === s.stopLoss.unit && s.stopLoss.value
        ? s.takeProfit.value / s.stopLoss.value
        : null;
  const rows = [
    [tx("بازار", "Market"), settings.symbol + " · " + settings.timeframe],
    [tx("خرید", "Buy"), describeExpression(s.longEntry, s)],
    [tx("فروش", "Sell"), describeExpression(s.shortEntry, s)],
    [tx("خروج خرید", "Exit long"), describeExpression(s.exitRules.long, s)],
    [tx("خروج فروش", "Exit short"), describeExpression(s.exitRules.short, s)],
    [
      tx("حد ضرر و سود", "Stop / target"),
      distance(s.stopLoss) + " / " + distance(s.takeProfit) + (ratio ? " · 1:" + Number(ratio.toFixed(3)) : ""),
    ],
    [
      tx("حجم", "Sizing"),
      s.positionSizing.value + (s.positionSizing.type === "fixedLots" ? " lots" : "% " + s.positionSizing.basis),
    ],
    [
      tx("سشن", "Session"),
      s.session
        ? s.session.start +
          " – " +
          s.session.end +
          " " +
          s.timezone +
          (s.session.closeAtEnd ? " · close at end" : " · hold")
        : "All market hours",
    ],
    [tx("حد روزانه", "Daily limit"), String(s.maxTradesPerDay)],
  ];
  return (
    <dl className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
      {rows.map(
        ([title, value], index) =>
          value && (
            <div className="flex flex-wrap items-center gap-2 py-2" key={title}>
              <dt className="w-28 text-slate-500">{title}</dt>
              <dd className="min-w-0 flex-1 break-words font-medium">
                <bdi>{value}</bdi>
              </dd>
              <button
                type="button"
                className={button}
                onClick={() => {
                  const target = document.getElementById(index ? "advanced-rules" : "describe");
                  if (target instanceof HTMLDetailsElement) target.open = true;
                  target?.scrollIntoView({ block: "center" });
                }}
              >
                {tx("ویرایش", "Edit")}
              </button>
            </div>
          ),
      )}
      {s.indicators
        .filter((i) => i.kind in definitions)
        .map((i) => (
          <div className="py-2 text-xs" key={i.id}>
            <dt>
              {i.kind} · {i.period}
            </dt>
            <dd>{definitions[i.kind as Feature]}</dd>
          </div>
        ))}
    </dl>
  );
}
