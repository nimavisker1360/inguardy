// Offline replay of the single historical token profile, not a forecast of traffic.
import { writeFileSync } from "node:fs";
import { price } from "../src/lib/ai-cost";
import {
  sol,
  modelIds,
  pricingVersion,
} from "../src/lib/ai-models";
import { columns } from "../src/lib/entitlements";
import { matrix, classify, type Task } from "../src/server/ai/classifier";
import { periods } from "../src/lib/billing";
import assert from "node:assert/strict";
import {
  MONTHLY_AI_DAILY_LIMIT,
  YEARLY_AI_DAILY_LIMIT,
} from "../src/lib/ai-daily-limit";
const rate = (id: string, input = 3727, output = 1049, write30 = 0) => {
  const cost = price(id, { input, cached: 0, output, write30 });
  assert.notEqual(cost, null);
  return cost!;
};
const profile = modelIds.map((id) => rate(id));
const mix = ([l, s, a]: number[]) => l * 0.7 + s * 0.2 + a * 0.1;
const [, , allAstra] = profile;
const baseline = rate(sol);
const unit = [baseline, allAstra, mix(profile)];
const table = [
  [
    "sku",
    "users",
    "utilization_pct",
    "scenario",
    "requests_day",
    "usd_request",
    "usd_day",
    "usd_30d",
    "usd_full_usage_30d",
    "usd_per_user_30d",
    "usd_per_user_term",
    "savings_vs_A_30d",
    "revenue_30d",
    "ai_gross_margin_pct",
    "break_even_term_price",
    "break_even_requests_user_day",
    "pricing_version",
  ].join(","),
];
const features = [
  [
    "task",
    "feature",
    "level",
    "default_model",
    "input",
    "output",
    "default_usd",
    "sol_usd",
    "astra_usd",
    "luna_usd",
    "pricing_version",
  ].join(","),
];
const summary = [
  "| پلن | قیمت دوره | اعتبار روزانه | Sol | Astra | ترکیب | صرفه‌جویی | حاشیهٔ ترکیب | نقطهٔ سربه‌سر روزانه |",
  "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
];
const csv = (v: (number | string)[]) =>
  v.map((x) => (typeof x === "number" ? +x.toFixed(9) : x)).join(",");
for (const [task, level] of Object.entries(matrix)) {
  const d = classify({ prompt: "", task: task as Task });
  features.push(
    csv([
      task,
      level ? d.feature : "local",
      level,
      modelIds[level - 1] ?? "LOCAL",
      level ? 3727 : 0,
      level ? 1049 : 0,
      profile[level - 1] ?? 0,
      level ? baseline : 0,
      level ? allAstra : 0,
      level ? profile[0] : 0,
      pricingVersion,
    ]),
  );
}
const offers = [49, 129, 239, 419, 149, 399, 749, 1299];
const byPlan = [
  "sku,task,level,usd_per_request,usd_per_user_day_at_full_usage,usd_per_user_30d_at_full_usage,usd_per_user_term_at_full_usage,pricing_version",
];
for (const [i, sku] of columns.slice(1).entries()) {
  const days = periods[i % 4],
    daily = days === 365 ? YEARLY_AI_DAILY_LIMIT : MONTHLY_AI_DAILY_LIMIT;
  const amount = offers[i],
    revenue = amount / days;
  const costs = unit.map((u) => u * daily * 30);
  for(const [task,level] of Object.entries(matrix)){
    const cost=profile[level-1]??0;
    byPlan.push(csv([sku,task,level,cost,cost*daily,cost*daily*30,cost*daily*days,pricingVersion]));
  }
  summary.push(
    "| " +
      [
        sku,
        amount,
        daily,
        ...costs.map((x) => x.toFixed(4)),
        (costs[0] - costs[2]).toFixed(4),
        (100 * (1 - costs[2] / (revenue * 30))).toFixed(2) + "%",
        (revenue / unit[2]).toFixed(2),
      ].join(" | ") +
      " |",
  );
  for (const users of [100, 500, 1000, 5000, 10000])
    for (const usage of [25, 50, 75, 100])
      for (const [j, u] of unit.entries()) {
        const n = (users * daily * usage) / 100,
          day = n * u,
          term = (day * days) / users;
        table.push(
          csv([
            sku,
            users,
            usage,
            "ABC"[j],
            n,
            u,
            day,
            day * 30,
            users * daily * 30 * u,
            (day * 30) / users,
            term,
            30 * n * (baseline - u),
            30 * users * revenue,
            100 * (1 - term / amount),
            term,
            revenue / u,
            pricingVersion,
          ]),
        );
      }
}
assert.equal(table.length, 481);
assert.equal(features.length, 44);
assert.equal(byPlan.length,345);
writeFileSync("docs/ai-router-plan-features.csv",byPlan.join("\n")+"\n");
writeFileSync("docs/ai-router-finance.csv", table.join("\n") + "\n");
writeFileSync("docs/ai-router-features.csv", features.join("\n") + "\n");
writeFileSync(
  "docs/ai-router-plans-fa.md",
  [
    "# مقایسهٔ هزینه و نقطهٔ سربه‌سر هشت پلن",
    "مبالغ به دلار و به‌ازای یک کاربر در ۳۰ روز با مصرف کامل اعتبار فعلی‌اند. قیمت دوره برای کل مدت خرید است. ستون آخر تعداد درخواست روزانه‌ای است که در آن هزینهٔ AI با درآمد روزانه برابر می‌شود. این مقدار مجوز مصرف نیست.",
    summary.join("\n"),
    "مبنای ثابت هر درخواست، ۳۷۲۷ توکن ورودی و ۱۰۴۹ خروجی بدون کش است. هزینهٔ Sol برابر " +
      baseline +
      "، هزینهٔ Astra برابر " +
      allAstra +
      " و میانگین وزنی ۷۰٪ Luna، ۲۰٪ Sol و ۱۰٪ Astra برابر " +
      unit[2].toFixed(8) +
      " دلار است. از یک نمونهٔ گذشته برای یکسان‌سازی مقایسه استفاده شده و برای هر قابلیت میانگین مستقل مشاهده نشده است.",
    "در [جدول کامل](ai-router-finance.csv) هر ردیف تنها یک پلن دارد. تعداد درخواست روزانه برابر تعداد کاربر × اعتبار روزانه × درصد مصرف با فرض یک اعتبار برای هر درخواست است. درآمد ۳۰ روز برابر قیمت دوره × ۳۰ ÷ طول دوره × تعداد کاربر است. حاشیهٔ ناخالص فقط هزینهٔ مدل را کسر می‌کند. قیمت سربه‌سر دوره برابر هزینهٔ AI یک کاربر در کل دوره است.",
    "ستون usd_full_usage_30d بیشینهٔ شبیه‌سازی در مصرف کامل همین الگوی توکن است. با توکن بیشتر، نوشتن کش یا تلاش‌های ناموفق هزینه می‌تواند از آن بیشتر شود. بدون سقف دلاری و محدودیت تلاش، بیشینهٔ قطعی صورتحساب قابل تعیین نیست. هزینه‌های پرداخت، مالیات، بازگشت وجه، پشتیبانی، داده و زیرساخت وارد نشده‌اند.",
    "[هزینهٔ ۴۳ قابلیت](ai-router-features.csv) برای متن و دادهٔ ساختاریافته است. مسیرهای محلی صفر هستند. هزینهٔ تصویر جداگانه نیازمند شمار توکن معتبر است. جدول شامل قابلیت‌های برنامه‌ریزی‌شده هم هست و فعال بودن آن‌ها را نشان نمی‌دهد.",
  ].join("\n\n") + "\n",
);
console.log(summary.join("\n"), unit);
