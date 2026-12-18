"use client";
import { useState } from "react";
import { AdminCard, inputClass } from "@/components/admin/AdminUI";
import {
  criteria,
  defaultPolicy,
  signals,
  target,
  suggest,
  policySchema,
  type Policy,
} from "@/lib/dna-recommendation";
import { axes, type Scores, type Question } from "@/lib/dna";
import type { AdminData } from "@/server/dna/admin";
import { Recommendation } from "./Recommendation";

type Props = {
  fa: boolean;
  version: number;
  live?: number;
  value?: Policy;
  change: (p: Policy) => void;
  questions: Question[];
};
export function RecommendationSettings({
  fa,
  value = defaultPolicy,
  change,
  version,
  live,
  questions,
}: Props) {
  const [answers, set] = useState<Record<string, string>>({
    P1: "over1y",
    P2: "execute",
    P3: "many",
    T: "75",
    R: "50",
    E: "75",
    D: "25",
  });
  const t = (en: string, ir: string) => (fa ? ir : en);
  const parsed = policySchema.safeParse(value);
  const scores = Object.fromEntries(
    axes.map((k) => {
      const size = k === "T" ? 4 : 2,
        missing = answers[k] === "?";
      return [
        k,
        {
          count: missing ? 0 : size,
          size,
          value: missing ? null : Number(answers[k] ?? 100),
        },
      ];
    }),
  ) as Scores;
  const field = inputClass + " w-full min-w-0";
  return (
    <div className="grid xl:grid-cols-2 gap-4 items-start">
      <AdminCard className="space-y-4 min-w-0">
        <h2 className="font-bold text-lg">
          {t("Recommendation Rules", "قواعد پیشنهاد")}
        </h2>
        <p>
          {t("Recommendation Version", "نسخه پیشنهاد")} · fit-1.r{version} ·{" "}
          {t("Live", "فعال")} {live ? "fit-1.r" + live : "—"}
        </p>
        <p>
          {t(
            "Save a draft or publish a new version above. Version log lets you inspect or restore past rules. Only new Trader DNA attempts use published changes.",
            "از بالای صفحه پیش‌نویس ذخیره یا نسخه جدید منتشر کنید. تاریخچه نسخه برای بازبینی و بازگردانی است. تغییرات فقط برای ارزیابی‌های جدید منتشر می‌شوند.",
          )}
        </p>
        <label className="block">
          {t(
            "Score threshold for technical skills, risk and habits",
            "آستانه تکنیکال، ریسک و عادت‌ها",
          )}
          <input
            type="number"
            min={1}
            max={100}
            className={field}
            value={value.threshold}
            onChange={(e) =>
              change({ ...value, threshold: Number(e.target.value) })
            }
          />
        </label>
        <h3 className="font-bold">
          {t("Scoring Weights", "وزن‌های امتیازدهی")}
        </h3>
        <p>
          {t(
            "0 disables a rule. The strongest match per plan wins. Coach wins a tie. Experience means at least six months. Report-only requests and conflicting experience answers bypass scoring.",
            "صفر قاعده را غیرفعال می‌کند. بالاترین وزن منطبق هر پلن ملاک است. در تساوی Coach انتخاب می‌شود. سابقه از شش ماه به بالا در نظر گرفته می‌شود. درخواست گزارش رایگان و تناقض تجربه امتیازدهی نمی‌شوند.",
          )}
        </p>
        {signals.map((k) => (
          <label
            key={k}
            className="flex items-center gap-2 justify-between border-b py-1"
          >
            <span>
              {criteria[k][fa ? "fa" : "en"]}
              <small className="block font-semibold text-blue-700 dark:text-blue-300">
                {target(k) === "COACH" ? "Coach" : "Full Path"}
              </small>
            </span>
            <input
              type="number"
              className={inputClass + " w-20"}
              min={0}
              max={100}
              value={value.weights[k]}
              onChange={(e) =>
                change({
                  ...value,
                  weights: { ...value.weights, [k]: Number(e.target.value) },
                })
              }
            />
          </label>
        ))}
      </AdminCard>
      <AdminCard className="space-y-4 min-w-0">
        <h2 className="font-bold text-lg">
          {t("Recommendation Preview", "پیش‌نمایش پیشنهاد")}
        </h2>
        <p>
          {t(
            "Try a profile with these unsaved rules. Simulations do not count towards conversions.",
            "پروفایل را با قواعد فعلی بررسی کنید. پیش‌نمایش در آمار تبدیل ثبت نمی‌شود.",
          )}
        </p>
        {questions.map((q) => (
          <label className="block" key={q.slot}>
            {q.prompt[fa ? "fa" : "en"]}
            <select
              className={field}
              value={answers[q.slot]}
              onChange={(e) => set({ ...answers, [q.slot]: e.target.value })}
            >
              {q.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.text[fa ? "fa" : "en"]}
                </option>
              ))}
            </select>
          </label>
        ))}
        <div className="grid grid-cols-2 gap-3">
          {Object.entries({
            T: t("Technical", "تکنیکال"),
            R: t("Risk", "ریسک"),
            D: t("Discipline", "انضباط"),
            E: t("Behavior", "رفتار"),
          }).map(([k, name]) => (
            <label key={k}>
              {name}
              <select
                className={field}
                value={answers[k]}
                onChange={(e) => set({ ...answers, [k]: e.target.value })}
              >
                {(k === "R"
                  ? [0, 50, 100]
                  : k === "T"
                    ? [0, 25, 50, 75, 100]
                    : [0, 25, 40, 60, 75, 100, "?"]
                ).map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          ))}
        </div>
        {parsed.success ? (
          <div className="rounded-xl bg-blue-500/10 p-3">
            <Recommendation
              value={suggest({ ...answers, scores }, parsed.data)}
              fa={fa}
            />
          </div>
        ) : (
          <p role="alert">
            {t(
              "Use whole weights from 0 to 100 and a threshold from 1 to 100.",
              "وزن صحیح بین صفر تا صد و آستانه بین یک تا صد لازم است.",
            )}
          </p>
        )}
      </AdminCard>
    </div>
  );
}
export function ConversionAnalytics({
  data,
  fa,
}: {
  data: AdminData["metrics"]["conversion"];
  fa: boolean;
}) {
  const t = (en: string, ir: string) => (fa ? ir : en);
  const rate = (n: number, d: number) =>
    d ? ((100 * n) / d).toFixed(1) + "%" : "—";
  return (
    <div className="space-y-3 min-w-0">
      <h2 className="font-bold text-lg">
        {t("Conversion Analytics", "تحلیل تبدیل")} · Trader DNA
      </h2>
      <p>
        {t("Assessment Completion Rate", "نرخ تکمیل ارزیابی")}{" "}
        <b>{rate(data.completed, data.started)}</b> ({data.completed}/
        {data.started}) · {t("Conversion", "تبدیل")}{" "}
        <b>{rate(data.converted, data.completed)}</b> ({data.converted}/
        {data.completed})
      </p>
      <h3 className="font-bold">
        {t("Recommended vs Purchased Plan", "پلن پیشنهادی و خریداری‌شده")}
      </h3>
      <p>
        {t(
          "Initial assessments only. First confirmed purchase within seven days of the latest report. Recent reports may still convert. Test and admin accounts are excluded.",
          "فقط ارزیابی اولیه و اولین خرید تأییدشده تا هفت روز پس از آخرین گزارش. فرصت خرید گزارش‌های جدید هنوز تمام نشده است. حساب آزمایشی و مدیر حذف شده‌اند.",
        )}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-start whitespace-nowrap">
          <thead>
            <tr>
              {[
                t("Version", "نسخه"),
                t("Suggested", "پیشنهاد"),
                t("Reports", "گزارش"),
                "Coach",
                "Full Path",
                t("Other", "سایر"),
                t("No purchase", "بدون خرید"),
                t("Conversion", "تبدیل"),
              ].map((s) => (
                <th className="p-2 text-start" key={s}>
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => {
              const paid = r.coach + r.full + r.other;
              return (
                <tr className="border-t" key={r.version + r.plan}>
                  {[
                    r.version,
                    r.plan,
                    r.completed,
                    r.coach,
                    r.full,
                    r.other,
                    r.completed - paid,
                    rate(paid, r.completed),
                  ].map((n, i) => (
                    <td className="p-2" key={i}>
                      {n}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!data.rows.length && (
        <p>
          {t(
            "No completed assessments in this period.",
            "در این بازه ارزیابی تکمیل نشده است.",
          )}
        </p>
      )}
    </div>
  );
}
