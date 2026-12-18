import { planNumber } from "@/lib/plan-comparison";
import { useState, useId } from "react";
import { Check, ChevronDown, Info, Minus, Columns3 } from "lucide-react";
import type { Benefits, Guide } from "@/lib/plan-guide";
import { comparison } from "@/lib/plan-comparison";
import s from "./journey.module.css";

type Group = ReturnType<typeof comparison>[number];

function Feature({ row, fa }: { row: Group["rows"][number]; fa: boolean }) {
  const [open, toggle] = useState(false);
  const id = useId();
  return (
    <tr>
      <th scope="row">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => toggle(!open)}
          onKeyDown={(e) => {
            if (e.key === "Escape") toggle(false);
          }}
        >
          {row.name}
          <Info size={15} aria-hidden />
        </button>
        <span id={id} className={s.hint} hidden={!open}>
          {row.hint}
        </span>
      </th>
      {row.values.map((value, i) => (
        <td key={i}>
          {typeof value === "string" ? (
            value
          ) : (
            <span className={value ? s.yes : s.no}>
              {value ? (
                <Check size={18} aria-hidden />
              ) : (
                <Minus size={17} aria-hidden />
              )}
              <span className="sr-only">
                {value
                  ? fa
                    ? "دارد"
                    : "Included"
                  : fa
                    ? "ندارد"
                    : "Not included"}
              </span>
            </span>
          )}
        </td>
      ))}
    </tr>
  );
}
function Section({
  group,
  fa,
  open,
  toggle,
}: {
  group: Group;
  fa: boolean;
  open: boolean;
  toggle: () => void;
}) {
  return (
    <tbody>
      <tr>
        <th scope="rowgroup" colSpan={4}>
          <button type="button" aria-expanded={open} onClick={toggle}>
            {group.title}
            <ChevronDown size={17} aria-hidden />
          </button>
        </th>
      </tr>
      {open &&
        group.rows.map((row) => <Feature key={row.name} row={row} fa={fa} />)}
    </tbody>
  );
}
export function ComparePlans({
  open,
  toggle,
  guide,
  coach,
  full,
  fa,
}: {
  open: boolean;
  toggle: (open: boolean) => void;
  guide: Guide;
  coach: Benefits;
  full: Benefits;
  fa: boolean;
}) {
  const [search, query] = useState("");
  const [different, filter] = useState(false);
  const [closed, collapse] = useState<string[]>([]);
  const t = (en: string, ir: string) => (fa ? ir : en);
  const needle = search.trim().toLowerCase();
  const all = comparison(guide, coach, full, fa);
  const differences = all
    .flatMap((g) => g.rows)
    .filter((r) => r.values[1] !== r.values[2]).length;
  const groups = all
    .map((g) => ({
      ...g,
      rows: g.rows.filter(
        (row) =>
          (!different || row.values[1] !== row.values[2]) &&
          [g.title, row.name, row.hint, ...row.values].some(
            (v) => typeof v === "string" && v.toLowerCase().includes(needle),
          ),
      ),
    }))
    .filter((g) => g.rows.length);
  const expanded = groups.some((g) => !closed.includes(g.title));
  function clear() {
    query("");
    filter(false);
    collapse([]);
  }
  return (
    <div className={s.compare} id="comparison">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="features"
        onClick={() => toggle(!open)}
      >
        <Columns3 size={18} aria-hidden />
        {fa ? "مقایسه همه امکانات" : "Compare All Features"}
        <ChevronDown size={17} aria-hidden />
      </button>
      <div hidden={!open} id="features">
        {open && (
          <>
            <div className={s.filters}>
              <label>
                {t("Feature Search", "جستجوی قابلیت")}
                <input
                  type="search"
                  placeholder={t("Search features…", "جستجو…")}
                  value={search}
                  onChange={(e) => {
                    query(e.target.value);
                    collapse([]);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") query("");
                  }}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={different}
                  onChange={(e) => {
                    filter(e.target.checked);
                    collapse([]);
                  }}
                />
                {t("Show Differences Only", "فقط تفاوت‌ها")}{" "}
                <small>Coach / Full Path</small>
              </label>
              <button
                disabled={!groups.length}
                onClick={() =>
                  collapse(expanded ? groups.map((g) => g.title) : [])
                }
              >
                {expanded
                  ? t("Collapse all", "بستن همه")
                  : t("Expand all", "باز کردن همه")}
              </button>
            </div>
            <p role="status" className={s.summary}>
              {groups.length
                ? t(
                    groups.reduce((sum, g) => sum + g.rows.length, 0) +
                      " features",
                    "تعداد قابلیت‌ها " +
                      planNumber(
                        groups.reduce((sum, g) => sum + g.rows.length, 0),
                        fa,
                      ),
                  )
                : t("No matches", "نتیجه‌ای پیدا نشد")}{" "}
              {!search && !different && (
                <span>
                  {" "}
                  · {planNumber(differences, fa)}
                  {t(" differences", " تفاوت")}
                </span>
              )}
              {(search || different) && (
                <button onClick={clear}>
                  {t("Reset filters", "حذف فیلترها")}
                </button>
              )}
            </p>
            {!!groups.length && (
              <table className={s.matrix}>
                <caption>
                  {t(
                    "Select a feature for details. Shared Credits come from one AI balance. The number beside each tool shows credits per request. Simulation runs are counted separately.",
                    "نام هر قابلیت را برای توضیح انتخاب کنید. اعتبار مشترک از یک موجودی کسر می‌شود. عدد کنار ابزار هزینه هر درخواست است. اجرای شبیه‌سازی جداگانه شمرده می‌شود.",
                  )}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{fa ? "امکانات" : "Features"}</th>
                    <th scope="col">{fa ? "رایگان" : "Free"}</th>
                    <th scope="col">{fa ? "مربی" : "Coach"}</th>
                    <th scope="col">{fa ? "مسیر کامل" : "Full Path"}</th>
                  </tr>
                </thead>
                {groups.map((group) => (
                  <Section
                    key={group.title}
                    group={group}
                    fa={fa}
                    open={!closed.includes(group.title)}
                    toggle={() =>
                      collapse(
                        closed.includes(group.title)
                          ? closed.filter((v) => v !== group.title)
                          : [...closed, group.title],
                      )
                    }
                  />
                ))}
              </table>
            )}
          </>
        )}
      </div>
    </div>
  );
}
