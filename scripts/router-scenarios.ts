import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import db from "../src/lib/prisma";
import { answerJournalQuestion } from "../src/server/ai/journal-chat-service";
import {
  classify,
  languages,
  type Language,
} from "../src/server/ai/classifier";
import { tradeQuery } from "../src/server/ai/trade-query";
import { journalPeriod } from "../src/server/ai/journal-period";

const metrics = {
  winRate:
    "win rate|نرخ برد|نسبة الفوز|kazanma oranı|tasa de aciertos|винрейт|胜率",
  profitFactor:
    "profit factor|ضریب سود|عامل الربح|kar faktörü|factor de beneficio|профит-фактор|盈利因子",
  netPnl:
    "net P&L|سود خالص|صافي الربح|net kâr|beneficio neto|чистая прибыль|净利润",
  riskReward:
    "risk/reward|ریسک به بازده|المخاطرة إلى العائد|risk/getiri|riesgo/beneficio|риск прибыль|风险回报",
  drawdown:
    "maximum drawdown|افت سرمایه|أقصى تراجع|en büyük düşüş|caída máxima|максимальная просадка|最大回撤",
  expectancy:
    "expectancy|امید ریاضی|التوقع الرياضي|beklenti|esperanza|матожидание|期望",
  averageWin:
    "average win|میانگین سود|متوسط الربح|ortalama kazanç|ganancia media|средняя прибыль|平均盈利",
  averageLoss:
    "average loss|میانگین زیان|متوسط الخسارة|ortalama zarar|pérdida media|средний убыток|平均亏损",
  consecutiveWins:
    "consecutive wins|برد متوالی|أرباح متتالية|üst üste kazanç|victorias consecutivas|победы подряд|连胜",
  consecutiveLosses:
    "consecutive losses|باخت متوالی|خسائر متتالية|üst üste zarar|pérdidas consecutivas|убытки подряд|连亏",
  tradingStatistics:
    "trade count|تعداد معاملات|عدد الصفقات|işlem sayısı|número de operaciones|количество сделок|交易笔数",
};
const scopes = [
  "last 10 trades|۱۰ معامله آخر|آخر ١٠ صفقات|son 10 işlem|últimas 10 operaciones|последние 10 сделок|最近10笔交易",
  "gold|طلا|الذهب|altın|oro|золото|黄金",
  "London session|سشن لندن|جلسة لندن|Londra seansı|sesión Londres|лондонская сессия|伦敦时段",
  "BUY|خرید|شراء|alış|compra|покупка|买入",
  "SELL|فروش|بيع|satış|venta|продажа|卖出",
  "account North|حساب North|حساب North|hesap North|cuenta North|счёт North|账户 North",
  "strategy Wave|استراتژی Wave|استراتيجية Wave|strateji Wave|estrategia Wave|стратегия Wave|策略 Wave",
  "playbook Peak|پلی بوک Peak|دليل التداول Peak|playbook Peak|playbook Peak|плейбук Peak|交易手册 Peak",
  "2026-03-04 to 2026-03-09|از ۲۰۲۶-۰۳-۰۴ تا ۲۰۲۶-۰۳-۰۹|من ٢٠٢٦-٠٣-٠٤ إلى ٢٠٢٦-٠٣-٠٩|2026-03-04 – 2026-03-09|2026-03-04 a 2026-03-09|2026-03-04 до 2026-03-09|2026-03-04 到 2026-03-09",
  "EURUSD New York|EURUSD نیویورک|EURUSD نيويورك|EURUSD New York|EURUSD Nueva York|EURUSD Нью-Йорк|EURUSD 纽约",
];
const now = new Date("2026-04-12T12:00:00Z");
const zone = "America/New_York";
async function run() {
  const url = "postgresql://lab@127.0.0.1:55438/router_test_ai";
  assert.equal(process.env.DATABASE_URL, url);
  assert.equal(process.env.DIRECT_URL, url);
  Object.assign(process.env, {
    AI_ROUTER_ENABLED: "true",
    AI_ROUTER_SHADOW_MODE: "false",
    OPENAI_API_KEY: "mock",
  });
  let calls = 0;
  global.fetch = async () => {
    calls++;
    throw Error("unexpected transport");
  };
  async function seed() {
    const user = await db.user.create({
      data: {
        email: randomUUID() + "@example.invalid",
        name: "Test",
        tradingAccounts: { create: [{ name: "North" }, { name: "South" }] },
        playbookStrategies: { create: [{ name: "Wave" }, { name: "Peak" }] },
      },
      include: { tradingAccounts: true, playbookStrategies: true },
    });
    const [north, south] = ["North", "South"].map(
      (x) => user.tradingAccounts.find((a) => a.name === x)!.id,
    );
    const [wave, peak] = ["Wave", "Peak"].map(
      (x) => user.playbookStrategies.find((a) => a.name === x)!.id,
    );
    const userId = user.id;
    await db.trade.createMany({
      data: Array.from({ length: 180 }, (_, i) => {
        const openedAt = new Date(Date.UTC(2026, 2, 1, i * 4));
        return {
          userId,
          accountId: i % 5 < 2 ? north : south,
          playbookId: i % 7 < 3 ? wave : peak,
          direction: i % 3 ? ("BUY" as const) : ("SELL" as const),
          status: "CLOSED" as const,
          symbol: i % 4 < 2 ? "XAUUSD" : "EURUSD",
          session: i % 3 ? "London" : "New York",
          commission: 0,
          profitLoss: [5, -8, -4, 0, 9, 11, -3, 6, 8, 17, -1][i % 11],
          rr: ((i % 8) + 1) / 3,
          openedAt,
          closedAt: openedAt,
        };
      }),
    });
    return { userId, north, south, wave, peak };
  }
  const { userId, north, south, wave, peak } = await seed();
  const other = await seed();
  // Independent SQL oracle. Window functions count runs and peak-to-trough
  // declines in closing order. Limit is applied only after the owner filter.
  const cases = new Set<string>();
  for (const [k, scope] of scopes.entries()) {
    const [ref] = await db.$queryRaw<Record<string, number>[]>`
 WITH base AS (SELECT "profitLoss" p,rr,"closedAt" t FROM "Trade"
 WHERE "userId"=${userId} AND status='CLOSED' AND
 CASE ${k}::int WHEN 0 THEN true WHEN 1 THEN symbol='XAUUSD'
 WHEN 2 THEN session='London' WHEN 3 THEN direction='BUY' WHEN 4 THEN direction='SELL'
 WHEN 5 THEN "accountId"=${north} WHEN 6 THEN "playbookId"=${wave} WHEN 7 THEN "playbookId"=${peak}
 WHEN 8 THEN "openedAt">='2026-03-04 05:00' AND "openedAt"<'2026-03-10 04:00'
 WHEN 9 THEN symbol='EURUSD' AND session='New York' END
 ORDER BY "openedAt" DESC LIMIT ${k === 0 ? 10 : 10000}),
 series AS (SELECT *,sum(p) OVER(ORDER BY t) equity,
 count(*) FILTER(WHERE p<=0) OVER(ORDER BY t) wr,count(*) FILTER(WHERE p>=0) OVER(ORDER BY t) lr FROM base),
 runs AS (SELECT *,greatest(0,max(equity) OVER(ORDER BY t))-equity dd,
 count(*) FILTER(WHERE p>0) OVER(PARTITION BY wr) w,
 count(*) FILTER(WHERE p<0) OVER(PARTITION BY lr) l FROM series)
 SELECT count(*)::int "tradingStatistics",avg((p>0)::int)*100::float8 "winRate",
 (sum(p) FILTER(WHERE p>0)/nullif(-sum(p) FILTER(WHERE p<0),0))::float8 "profitFactor",
 sum(p)::float8 "netPnl",avg(rr)::float8 "riskReward",max(dd)::float8 drawdown,
 avg(p)::float8 expectancy,(avg(p) FILTER(WHERE p>0))::float8 "averageWin",
 (avg(p) FILTER(WHERE p<0))::float8 "averageLoss",max(w)::int "consecutiveWins",max(l)::int "consecutiveLosses" FROM runs`;
    for (const [i, language] of languages.entries())
      for (const [key, word] of Object.entries(metrics)) {
        const content = word.split("|")[i] + " " + scope.split("|")[i];
        assert(!cases.has(content));
        cases.add(content);
        assert.equal(classify({ prompt: content, language }).level, 0, content);
        const result = await answerJournalQuestion({
          userId,
          language,
          timeZone: zone,
          messages: [{ role: "user", content }],
        });
        const m = result.meta;
        assert(
          "groups" in m &&
            m.model === "LOCAL" &&
            m.credits === 0 &&
            !m.clarification,
          content + " " + result.answer,
        );
        assert.equal(m.totalTrades, ref.tradingStatistics, content);
        const actual = m.groups[0].entries.find((e) => e.key === key);
        assert(
          actual?.value != null &&
            ref[key] != null &&
            Math.abs(actual.value - ref[key]) < 1e-7,
          content + " " + JSON.stringify(actual) + " vs " + ref[key],
        );
        assert.equal(calls, 0);
      }
  }
  assert.equal(cases.size, 770);
  console.log(
    "PASS",
    cases.size,
    "unique journal questions checked against SQL",
  );
  const ask = (q: string, l: Language = "en") =>
    tradeQuery(userId, null, q, l, zone, now);
  const local = async (q: string, n: number) => {
    assert.equal(classify({ prompt: q }).level, 0, q);
    const r = await ask(q);
    assert.equal(r.meta.totalTrades, n, q + " " + r.answer);
    assert(!r.meta.clarification, q);
    return r;
  };
  const example = await local(
    "نرخ برد ۲۰ معامله آخر طلا در سشن لندن طی ماه گذشته",
    20,
  );
  const [combined] = await db.$queryRaw<
    { rate: number }[]
  >`SELECT avg(("profitLoss">0)::int)*100::float8 rate FROM
    (SELECT "profitLoss" FROM "Trade" WHERE "userId"=${userId} AND symbol='XAUUSD' AND session='London'
    AND "openedAt">='2026-03-01 05:00' AND "openedAt"<'2026-04-01 04:00' ORDER BY "openedAt" DESC LIMIT 20) q`;
  assert.equal(example.meta.groups[0].entries[0].value, combined.rate);
  const periods = [
    ["2026-04-12", "today|امروز|اليوم|bugün|hoy|сегодня|今天"],
    ["2026-04-11", "yesterday|دیروز|أمس|dün|ayer|вчера|昨天"],
    [
      "2026-04-06",
      "this week|این هفته|هذا الأسبوع|bu hafta|esta semana|эта неделя|本周",
    ],
    [
      "2026-03-30",
      "last week|هفته گذشته|الأسبوع الماضي|geçen hafta|semana pasada|прошлая неделя|上周",
    ],
    [
      "2026-03-30",
      "last 2 weeks|۲ هفته اخیر|آخر ٢ أسابيع|son 2 hafta|últimas 2 semanas|последние 2 недели|最近2周",
    ],
    [
      "2026-02-13",
      "last 2 months|۲ ماه گذشته|آخر ٢ أشهر|son 2 ay|últimos 2 meses|последние 2 месяца|最近2个月",
    ],
    [
      "2026-04-01",
      "this month|این ماه|هذا الشهر|bu ay|este mes|этот месяц|本月",
    ],
    [
      "2026-03-01",
      "last month|ماه قبل|الشهر الماضي|geçen ay|mes pasado|прошлый месяц|上月",
    ],
    ["2026-01-01", "this year|امسال|هذا العام|bu yıl|este año|этот год|今年"],
    [
      "2025-01-01",
      "last year|سال قبل|العام الماضي|geçen yıl|año pasado|прошлый год|去年",
    ],
    [
      "2026-04-01",
      "this quarter|این فصل|هذا الربع|bu çeyrek|este trimestre|этот квартал|本季度",
    ],
    [
      "2026-01-01",
      "last quarter|فصل گذشته|الربع الماضي|geçen çeyrek|trimestre pasado|прошлый квартал|上季度",
    ],
  ];
  const pairs =
    "compare today with yesterday|امروز با دیروز|اليوم مقابل أمس|bugün ile dün karşılaştır|compara hoy con ayer|сравни сегодня с вчера|比较今天和昨天";
  const wins =
    "last 7 winning trades|۷ معامله برنده آخر|آخر ٧ صفقات رابحة|son 7 kârlı işlem|últimas 7 operaciones ganadoras|последние 7 прибыльных сделок|最近7笔盈利交易";
  const losses =
    "last 7 losing trades|۷ معامله بازنده آخر|آخر ٧ صفقات خاسرة|son 7 zararlı işlem|últimas 7 operaciones perdedoras|последние 7 убыточных сделок|最近7笔亏损交易";
  for (const [i, l] of languages.entries()) {
    const word = (v: string) => v.split("|")[i];
    for (const [expected, text] of periods)
      assert.equal(
        journalPeriod(word(text), zone, now)?.from,
        expected,
        word(text),
      );
    const pair = word(pairs);
    assert.equal(classify({ prompt: pair }).level, 0, pair);
    const result = await ask(pair, l);
    assert.equal(result.meta.groups.length, 2, pair);
    assert(result.meta.differences.every((d) => d.percent == null));
    for (const [query, rate] of [
      [wins, 100],
      [losses, 0],
    ] as const) {
      const q = word(metrics.winRate) + " " + word(query);
      const res = await local(q, 7);
      assert.equal(res.meta.groups[0].entries[0].value, rate, q);
    }
    // First two UTC fixtures fall on February 28 in New York.
    const multi = await local(
      word(metrics.winRate) +
        " " +
        word(metrics.profitFactor) +
        " " +
        word(periods[7][1]),
      178,
    );
    assert.equal(multi.meta.groups[0].entries.length, 2);
    assert(multi.meta.groups[0].entries.every((e) => e.value !== null));
  }
  console.log(
    "PASS seven languages, 84 calendar windows, prior periods, wins, losses and multiple metrics",
  );
  const [rolling] = await db.$queryRaw<
    { n: number; rate: number }[]
  >`SELECT count(*)::int n,avg(("profitLoss">0)::int)*100::float8 rate FROM "Trade" WHERE "userId"=${userId} AND "openedAt">='2026-03-30 04:00' AND "openedAt"<'2026-04-13 04:00'`;
  assert.equal(rolling.n, 5);
  for (const q of ["win rate last 2 weeks", "نرخ برد دو هفته اخیر"])
    assert.equal(
      (await local(q, rolling.n)).meta.groups[0].entries[0].value,
      rolling.rate,
    );
  await local("win rate last 2 months", 180);
  await local("win rate Q1 2026", 180);
  await local("تعداد معاملات فصل گذشته", 180);
  await local("net P&L last 10 winning trades", 10);
  await local("win rate last 10 losing trades", 10);
  await local("win rate and profit factor this month", 0);
  const compare = await local(
    "win rate last 20 trades vs previous 20 trades",
    20,
  );
  assert.equal(compare.meta.groups[1].total, 20);
  const first = compare.meta.groups[0].entries[0].value!,
    second = compare.meta.groups[1].entries[0].value!;
  assert.equal(compare.meta.differences[0].delta, first - second);
  assert.equal(
    compare.meta.differences[0].percent,
    (100 * (first - second)) / second,
  );
  for (const prompt of [
    "امروز با دیروز",
    "این هفته با هفته گذشته",
    "لندن با نیویورک",
    "طلا با EURUSD",
    "۲۰ معامله آخر با ۲۰ معامله قبل",
    "compare strategy Wave with strategy Peak",
    "win rate account North vs account South",
    "win rate today vs yesterday vs last month",
  ]) {
    assert.equal(classify({ prompt }).level, 0, prompt);
    const r = await ask(prompt);
    assert.equal(
      r.meta.groups.length,
      prompt.endsWith("last month") ? 3 : 2,
      prompt + " " + r.answer,
    );
  }
  for (const q of [
    "win rate",
    "win rate last blue moons",
    "نرخ برد سشن ناشناخته",
    "win rate 2026-02-30",
    "win rate today account Unknown",
    "win rate Februaryish",
    "win rate gold last blarg",
    "win rate 0 trades",
    "win rate last 300000 trades",
    "win rate strategy Unknown vs strategy Peak",
  ]) {
    assert((await ask(q)).meta.clarification, q);
  }
  await assert.rejects(
    tradeQuery(other.userId, north, "win rate today", "en", zone, now),
    /account not found/,
  );
  const special = await db.trade.create({
    data: {
      userId,
      accountId: south,
      symbol: "US30",
      direction: "BUY",
      status: "OPEN",
      openedAt: now,
    },
  });
  const open = await local("trade count open US30", 1);
  assert.equal(open.meta.closedTrades, 0);
  await db.trade.update({
    where: { id: special.id },
    data: { status: "CLOSED", closedAt: now },
  });
  assert.equal(
    (await local("win rate closed US30", 1)).meta.groups[0].entries[0].value,
    null,
  );
  assert.equal(
    (await local("win rate last 999 trades", 181)).meta.groups[0].entries[0]
      .value,
    null,
  );
  const fall = journalPeriod("2026-11-01", zone, now)!;
  assert.equal(+fall.openedAt.lt - +fall.openedAt.gte, 25 * 3600000);
  assert.equal(calls, 0);
  assert.equal(await db.aiUsageEvent.count({ where: { userId } }), 0);
  console.log(
    "PASS combined windows, empty data, accounts, comparison deltas, missing values, DST, privacy, no events, no calls",
  );
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
