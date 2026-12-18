import { axes, type Kind } from "@/lib/dna";
import type { Guidance } from "@/server/dna/path";
export const kindName = (k: Kind, fa: boolean) =>
  k === "monthly"
    ? fa
      ? "مرور ماهانه"
      : "Monthly review"
    : k === "supplement"
      ? fa
        ? "ارزیابی تکمیلی"
        : "Supplement"
      : fa
        ? "ارزیابی اولیه"
        : "Initial assessment";
export function Trend({ g, fa }: { g: Guidance; fa: boolean }) {
  const rows = g.trend,
    n = g.notes,
    t = (a: string, b: string) => (fa ? b : a),
    date = (s: string) => new Date(s).toLocaleDateString(fa ? "fa" : "en");
  const latest = rows.at(-1),
    previous = rows.at(-2);
  const color = ["#3b82f6", "#10b981", "#f97316", "#a78bfa", "#ec4899"];
  return (
    <section className="rounded-2xl border p-5 space-y-3 text-sm dark:border-slate-700">
      <b>
        {kindName(g.kind, fa)} · {t("Progress", "روند پیشرفت")}
      </b>
      {latest && previous && (
        <>
          <svg
            style={{ direction: "ltr" }}
            viewBox="0 0 500 154"
            className="w-full max-w-xl"
            role="img"
            aria-label={t("Scores over time", "تغییر امتیاز با زمان")}
          >
            {[0, 50, 100].map((v) => (
              <g key={v}>
                <text x="0" y={135 - v * 1.2} fontSize={12} fill="currentColor">
                  {v}
                </text>
                <path
                  d={"M32 " + (130 - v * 1.2) + "H490"}
                  stroke="#64748b"
                  opacity=".4"
                />
              </g>
            ))}
            {axes.map((k, i) =>
              rows.map((row, j) => {
                const a = row.scores[k],
                  b = rows[j - 1]?.scores[k],
                  dx = 446 / (rows.length - 1),
                  x = 38 + j * dx;
                if (a.value === null || a.count < a.size) return null;
                const y = 130 - a.value * 1.2;
                return (
                  <g key={k + j} fill={color[i]}>
                    {b && b.value !== null && b.count === b.size && (
                      <line
                        x1={x - dx}
                        y1={130 - b.value * 1.2}
                        x2={x}
                        y2={y}
                        stroke={color[i]}
                        strokeWidth="2"
                      />
                    )}
                    <circle cx={x} cy={y} r="4">
                      <title>
                        {date(row.date)} · {k} {a.value}
                      </title>
                    </circle>
                  </g>
                );
              }),
            )}
          </svg>
          <p>
            {date(previous.date)} → {date(latest.date)}
          </p>
          <div className="flex flex-wrap gap-4">
            {axes.map((k, i) => {
              const a = latest.scores[k],
                b = previous.scores[k],
                v =
                  a.value === null ||
                  b.value === null ||
                  a.count < a.size ||
                  b.count < b.size
                    ? null
                    : a.value - b.value;
              return (
                <span key={k}>
                  <b style={{ color: color[i] }}>
                    {
                      (fa
                        ? ["مبانی", "تکنیکال", "ریسک", "رفتار", "انضباط"]
                        : [
                            "Basics",
                            "Charts",
                            "Risk",
                            "Behavior",
                            "Discipline",
                          ])[i]
                    }
                  </b>{" "}
                  <bdi>{v === null ? "—" : (v > 0 ? "+" : "") + v}</bdi>
                </span>
              );
            })}
          </div>
        </>
      )}
      <p>
        {t(
          "Only complete axes from the same assessment type and version are compared. Different questions limit precision.",
          "مقایسه فقط بین محورهای کامل یک نوع و نسخه انجام می‌شود. تفاوت سؤال‌ها دقت مقایسه را محدود می‌کند.",
        )}
      </p>
      {n && (
        <p>
          {t(
            "Journal · closed trades with notes / all closed trades",
            "ژورنال · معاملات بسته دارای یادداشت تقسیم بر کل معاملات بسته",
          )}{" "}
          · {date(n.from)} – {date(n.until)} · {n.noted}/{n.count} ={" "}
          {Math.round((n.noted / n.count) * 100)}% ·{" "}
          {t("Self-reported discipline", "انضباط خوداظهاری")}{" "}
          {latest?.scores.D.value ?? "—"}
        </p>
      )}
    </section>
  );
}
