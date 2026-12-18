import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mock } from "node:test";
import { PrismaClient, type Prisma } from "@prisma/client";
import { classify, type Language } from "../src/server/ai/classifier";

const db = new PrismaClient({ log: [{ level: "query", emit: "event" }] });
const queries: Prisma.QueryEvent[] = [];
db.$on("query", (e) => {
  if (e.query.includes("SELECT t.status::text")) queries.push(e);
});
const tickers = [
  "AAPL",
  "TSLA",
  "NVDA",
  "MSFT",
  "XAUUSD",
  "XAUUSDm",
  "XAUUSD.a",
  "EURUSD.pro",
  "EURUSD",
  "BTCUSDT",
  "ETHUSD",
  "US30",
  "NAS100",
  "GER40",
  "UKOIL",
  "LAB-42_x",
  "#TEST.z",
];
const zones = ["UTC", "Europe/Istanbul", "Europe/London", "America/New_York"];
const today = "2026-12-18",
  yesterday = "2026-12-17";
type Filter = {
  start?: string;
  end?: string;
  symbol?: string;
  clock?: number[];
  session?: string;
  direction?: string;
  limit?: number;
  strategy?: string;
  book?: string;
};
const day = (date: string): Filter => ({ start: date, end: date });
const dialects: Language[] = ["en", "fa", "ar", "tr", "es", "ru", "zh"];
const rate =
  "win rate|نرخ برد|نسبة الفوز|kazanma oranı|tasa de aciertos|винрейт|胜率";
const factor =
  "profit factor|ضریب سود|عامل الربح|kar faktörü|factor de beneficio|профит-фактор|盈利因子";
const net =
  "net profit|سود خالص|صافي الربح|net kâr|beneficio neto|чистая прибыль|净利润";
const periods: [string, string?, string?][] = [
  [
    "in 2025|در سال ۲۰۲۵|عام ٢٠٢٥|2025 yılında|en 2025|в 2025 году|2025年",
    "2025-01-01",
    "2025-12-31",
  ],
  [
    "January 2025|ژانویه ۲۰۲۵|يناير ٢٠٢٥|ocak 2025|enero de 2025|январь 2025|2025年1月",
    "2025-01-01",
    "2025-01-31",
  ],
  [
    "December 2026|دسامبر ۲۰۲۶|ديسمبر ٢٠٢٦|aralık 2026|diciembre 2026|декабрь 2026|2026年12月",
    "2026-12-01",
    "2026-12-31",
  ],
  [
    "Q1 2025|فصل اول ۲۰۲۵|الربع الأول ٢٠٢٥|birinci çeyrek 2025|primer trimestre 2025|первый квартал 2025|2025年第一季度",
    "2025-01-01",
    "2025-03-31",
  ],
  [
    "second quarter 2026|سه ماهه دوم ۲۰۲۶|الربع الثاني ٢٠٢٦|ikinci çeyrek 2026|segundo trimestre 2026|второй квартал 2026|2026年第二季度",
    "2026-04-01",
    "2026-06-30",
  ],
  [
    "first half 2025|نیمه اول سال ۲۰۲۵|النصف الأول ٢٠٢٥|birinci yarı 2025|primer semestre 2025|первое полугодие 2025|2025年上半年",
    "2025-01-01",
    "2025-06-30",
  ],
  [
    "second half 2026|نیمه دوم ۲۰۲۶|النصف الثاني ٢٠٢٦|ikinci yarı 2026|segundo semestre 2026|второе полугодие 2026|2026年下半年",
    "2026-07-01",
    "2026-12-31",
  ],
  [
    "before D|قبل از D|قبل D|D önce|antes de D|до D|D之前",
    undefined,
    "2026-11-30",
  ],
  ["after D|بعد از D|بعد D|D sonra|después de D|после D|D之后", "2026-12-02"],
  ["since D|از تاریخ D|منذ D|D'den beri|desde D|с D|自D", "2026-12-01"],
  [
    "until D|تا تاریخ D|حتى D|D'e kadar|hasta D|по D|截至D",
    undefined,
    "2026-12-01",
  ],
  [
    "through D|تا پایان روز D|إلى D|D kadar|hasta el D|по D|直到D",
    undefined,
    "2026-12-01",
  ],
  ["on D|در تاریخ D|في D|D'de|el D|D|在D", "2026-12-01", "2026-12-01"],
  [
    "between D and E|بین دو تاریخ D و E|بين D و E|D ile E|entre D y E|между D и E|从D到E",
    "2026-12-01",
    "2026-12-10",
  ],
  [
    "from D to E|از تاریخ D تا تاریخ E|من D إلى E|D – E|de D a E|с D до E|D至E",
    "2026-12-01",
    "2026-12-10",
  ],
];

async function main() {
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
    throw Error("unexpected provider request");
  };
  // Capture SQL as sent by Prisma, without mocking the DB or the transaction.
  Object.assign(globalThis, { prisma: db });
  const { answerJournalQuestion } = await import(
    "../src/server/ai/journal-chat-service"
  );
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-18T12:00Z") });
  async function seed() {
    return db.user.create({
      data: {
        name: "Lab",
        email: randomUUID() + "@example.invalid",
        tradingAccounts: { create: [{ name: "North" }, { name: "South" }] },
        playbookStrategies: { create: [{ name: "Wave" }, { name: "Peak" }] },
      },
      include: { tradingAccounts: true, playbookStrategies: true },
    });
  }
  const owner = await seed(),
    other = await seed(),
    userId = owner.id;
  const [north, south] = ["North", "South"].map(
    (name) => owner.tradingAccounts.find((a) => a.name === name)!.id,
  );
  const [wave, peak] = ["Wave", "Peak"].map(
    (name) => owner.playbookStrategies.find((a) => a.name === name)!.id,
  );
  const dates = [
    "2024-12-31",
    "2025-01-01",
    "2025-01-31",
    "2025-02-01",
    "2025-03-31",
    "2025-04-01",
    "2025-06-30",
    "2025-07-01",
    "2025-12-31",
    "2026-01-01",
    "2026-03-08",
    "2026-03-29",
    "2026-04-01",
    "2026-06-30",
    "2026-07-01",
    "2026-10-25",
    "2026-11-01",
    "2026-11-18",
    "2026-11-19",
    "2026-11-30",
    "2026-12-01",
    "2026-12-02",
    "2026-12-07",
    "2026-12-10",
    "2026-12-11",
    "2026-12-14",
    "2026-12-16",
    yesterday,
    today,
    "2026-12-19",
  ];
  const times = [
    "00:00",
    "00:30",
    "01:00",
    "01:30",
    "02:00",
    "02:30",
    "03:59",
    "04:00",
    "04:59",
    "05:00",
    "05:30",
    "05:59",
    "06:00",
    "06:30",
    "06:59",
    "07:00",
    "08:59",
    "09:00",
    "09:59",
    "10:00",
    "11:59",
    "12:00",
    "13:00",
    "14:29",
    "14:30",
    "15:00",
    "16:44",
    "16:45",
    "20:59",
    "21:00",
    "21:59",
    "22:00",
    "23:59",
  ];
  const rows = dates.flatMap((d, j) =>
    times.map((t, i) => {
      const openedAt = new Date(d + "T" + t + "Z");
      return {
        userId,
        accountId: north,
        openedAt,
        closedAt: openedAt,
        status: "CLOSED" as const,
        playbookId: i % 3 ? wave : peak,
        session: i % 2 ? "London" : "New York",
        direction: i % 4 ? ("BUY" as const) : ("SELL" as const),
        symbol: tickers[(i + 3 * j) % tickers.length],
        commission: 0,
        profitLoss: [4, 0, -3, 5, -8, 7, -1][(i + j) % 7],
      };
    }),
  );
  await db.trade.createMany({
    data: [
      ...rows,
      ...["BTCUSD", "OTHER", "AAPL"].map((symbol) => ({
        ...rows.at(-40)!,
        symbol,
        accountId: south,
        profitLoss: -500,
      })),
      {
        ...rows.at(-40)!,
        userId: other.id,
        accountId: other.tradingAccounts[0].id,
        playbookId: null,
        symbol: "PRIVATE",
      },
    ],
  });
  await db.symbolSpecification.createMany({
    data: ["SPEC.a", "IN", "THE"].map((symbol) => ({
      symbol,
      accountId: north,
    })),
  });
  // Independent reference: project each synthetic instant to its local calendar,
  // then compare literal keys. No application period, symbol or metric helpers.
  const reference = new Map(
    zones.map((timeZone) => {
      const fmt = new Intl.DateTimeFormat("sv-SE", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      });
      return [
        timeZone,
        rows.map((r) => {
          const [date, time] = fmt.format(r.openedAt).split(" ");
          const [h, m] = time.split(":").map(Number);
          return { ...r, date, minute: h * 60 + m };
        }),
      ];
    }),
  );
  function expected(zone: string, f: Filter) {
    const matches = reference
      .get(zone)!
      .filter((r) => {
        let date = r.date;
        if (f.clock) {
          const [a, b] = f.clock;
          const elapsed = (r.minute - a + 1440) % 1440;
          if (elapsed >= (b - a + 1440) % 1440) return false;
          if (r.minute < a)
            date = new Date(Date.parse(date) - 86400000)
              .toISOString()
              .slice(0, 10);
        }
        return (
          (!f.start || date >= f.start) &&
          (!f.end || date <= f.end) &&
          (!f.symbol || r.symbol === f.symbol) &&
          (!f.session || r.session === f.session) &&
          (!f.direction || r.direction === f.direction) &&
          (!f.strategy || r.playbookId === f.strategy) &&
          (!f.book || r.playbookId === f.book)
        );
      })
      .reverse()
      .slice(0, f.limit);
    const pos = matches.filter((r) => r.profitLoss > 0),
      n = matches.length;
    const gains = pos.reduce((a, r) => a + r.profitLoss, 0),
      total = matches.reduce((a, r) => a + r.profitLoss, 0);
    return {
      n,
      winRate: n ? (100 * pos.length) / n : null,
      netPnl: n ? total : null,
      profitFactor: gains === total ? null : gains / (gains - total),
      tradingStatistics: n,
    };
  }
  const failures: string[] = [];
  let good = 0,
    clarified = 0;
  const unique = new Set<string>();
  for (const [index, language] of dialects.entries()) {
    const word = (s: string) => s.split("|")[index];
    const wr = word(rate),
      pf = word(factor),
      pnl = word(net),
      and = word("and|و|و|ve|y|и|和");
    const current = word("today|امروز|اليوم|bugün|hoy|сегодня|今天"),
      prior = word("yesterday|دیروز|أمس|dün|ayer|вчера|昨天");
    const gold = word("gold|طلا|الذهب|altın|oro|золото|黄金");
    const london = word("London|لندن|لندن|Londra|Londres|Лондон|伦敦");
    const ny = word(
      "New York|نیویورک|نيويورك|New York|Nueva York|Нью-Йорк|纽约",
    );
    async function check(
      content: string,
      filters: Filter[],
      zone = "UTC",
      metrics = ["winRate"],
      accountId: string | null = north,
    ) {
      const id = language + " " + zone + " " + content;
      assert(!unique.has(id), id);
      unique.add(id);
      try {
        const c = classify({ prompt: content });
        assert.equal(c.language, language, id);
        assert.equal(
          c.task,
          metrics[0] === "winRate" ? "winRate" : "tradingStatistics",
          id,
        );
        assert.equal(c.level, 0, id);
        queries.length = 0;
        const { meta, answer } = await answerJournalQuestion({
          userId,
          language: "en",
          accountId,
          timeZone: zone,
          messages: [{ role: "user", content }],
        });
        assert("groups" in meta, id);
        assert.equal(meta.language, language, id);
        assert.equal(meta.timeZone, zone, id);
        const first = filters[0];
        if (first?.start && first.start === first.end && meta.period) {
          const dstHours =
            zone === "America/New_York"
              ? { "2026-03-08": 23, "2026-11-01": 25 }
              : zone === "Europe/London"
                ? { "2026-03-29": 23, "2026-10-25": 25 }
                : {};
          const hours = (dstHours as Record<string, number>)[first.start] ?? 24;
          assert.equal(
            +meta.period.openedAt.lt - +meta.period.openedAt.gte,
            hours * 3600000,
            id,
          );
        }
        assert.equal(meta.model, "LOCAL", id);
        assert.equal(meta.credits, 0, id);
        assert.equal(calls, 0, id);
        const ledger = await db.aiUsageEvent.aggregate({
          where: { userId },
          _sum: { creditCost: true, estimatedUsd: true },
          _count: true,
        });
        assert.equal(ledger._count, 0, id);
        assert.equal(ledger._sum.creditCost ?? 0, 0, id);
        assert.equal(Number(ledger._sum.estimatedUsd ?? 0), 0, id);
        assert.equal(meta.clarification, !filters.length, id + " " + answer);
        assert.equal(queries.length, filters.length, id);
        assert.equal(meta.groups.length, filters.length, id);
        assert.equal(
          meta.differences.length,
          Math.max(0, filters.length - 1) * metrics.length,
          id,
        );
        if (!filters.length) {
          assert(answer && !answer.includes("n="));
          clarified++;
          return;
        }
        for (const [j, f] of filters.entries()) {
          const { query, params } = queries[j],
            g: (typeof meta.groups)[number] = meta.groups[j],
            ref = expected(zone, f);
          assert.match(query, /t\."userId"=.*a\."userId"=/);
          assert(
            query.includes('t."accountId"=') &&
              params.includes(north) &&
              params.includes(userId),
            id,
          );
          assert(
            query.includes(
              metrics.includes("tradingStatistics")
                ? "t.status IN"
                : "t.status='CLOSED'",
            ),
            id,
          );
          assert.equal(query.includes("t.symbol="), !!f.symbol, id);
          assert.equal(query.includes("t.session ~*"), !!f.session, id);
          assert.equal(query.includes("t.direction::text="), !!f.direction, id);
          assert.equal(
            query.includes('t."playbookId"='),
            !!(f.strategy || f.book),
            id,
          );
          assert.equal(query.includes("LIMIT"), !!f.limit, id);
          assert.equal(query.includes("extract(minute"), !!f.clock, id);
          const overnight = f.clock && f.clock[0] > f.clock[1];
          assert.equal(
            query.includes(overnight ? "END)>=" : 't."openedAt">='),
            !!f.start,
            id,
          );
          assert.equal(
            query.includes(overnight ? "END)<=" : 't."openedAt"<'),
            !!f.end,
            id,
          );
          for (const value of [
            f.symbol,
            f.direction,
            f.strategy,
            f.book,
            f.limit,
            ...(f.clock ? [zone, ...f.clock] : []),
          ])
            if (value != null)
              assert(JSON.parse(params).includes(value), id + " " + params);
          for (const value of [
            "North",
            f.symbol,
            f.start,
            f.end,
            f.session,
            f.direction,
          ])
            if (value) assert(g.scope.includes(value), id + " " + g.scope);
          assert.equal(g.total, ref.n, id);
          assert.equal(g.closed, ref.n, id);
          assert.deepEqual(
            g.entries.map((e) => e.key),
            metrics,
            id,
          );
          for (const e of g.entries) {
            assert.equal(e.n, ref.n, id);
            assert.equal(e.value, ref[e.key as keyof typeof ref], id);
            if (j) {
              const d: (typeof meta.differences)[number] =
                meta.differences.find(
                  (x) => x.key === e.key && x.group === j + 1,
                )!;
              const a = expected(zone, filters[0])[e.key as keyof typeof ref],
                b = e.value;
              const delta = a == null || b == null ? null : a - b;
              assert.equal(d.delta, delta, id);
              assert.equal(
                d.percent,
                delta == null || !b ? null : (100 * delta) / Math.abs(b),
                id,
              );
            }
          }
        }
        good++;
      } catch (error) {
        if (!(error instanceof assert.AssertionError)) throw error;
        failures.push(id + " " + error.message.split("\n")[0]);
      }
    }
    for (const [i, [text, start, end]] of periods.entries()) {
      const period = word(text)
        .replace(/D(?![a-z])/u, "2026-12-01")
        .replace("E", "2026-12-10");
      await check(wr + " " + period, [{ start, end }], zones[i % 4]);
    }
    for (const symbol of [...tickers, "SPEC.a"])
      await check(
        wr + " " + symbol + " " + prior,
        [{ ...day(yesterday), symbol }],
        "Europe/Istanbul",
      );
    for (const alias of [
      gold,
      "BTC",
      word("Bitcoin|بیت کوین|بيتكوين|bitcoin|bitcoin|биткоин|比特币"),
    ])
      await check(wr + " " + alias, [
        { symbol: alias === gold ? "XAUUSD" : "BTCUSDT" },
      ]);
    const pair = [day(today), day(yesterday)];
    await check(wr + " " + current + " " + and + " " + prior, pair);
    await check([wr, and, pf, current].join(" "), [pair[0]], "UTC", [
      "winRate",
      "profitFactor",
    ]);
    await check([wr, and, pf, current, and, prior].join(" "), pair, "UTC", [
      "winRate",
      "profitFactor",
    ]);
    await check([wr, london, and, ny].join(" "), [
      { session: "London" },
      { session: "New York" },
    ]);
    await check([wr, gold, and, "EURUSD"].join(" "), [
      { symbol: "XAUUSD" },
      { symbol: "EURUSD" },
    ]);
    await check(
      pnl +
        " " +
        word(
          "this week and last week|این هفته و هفته گذشته|هذا الأسبوع و الأسبوع الماضي|bu hafta ve geçen hafta|esta semana y semana pasada|эта неделя и прошлая неделя|本周和上周",
        ),
      [
        { start: "2026-12-14", end: today },
        { start: "2026-12-07", end: "2026-12-13" },
      ],
      "UTC",
      ["netPnl"],
    );
    await check(
      word(
        "performance this month and last month|عملکرد این ماه و ماه قبل|أداء هذا الشهر و الشهر الماضي|performans bu ay ve geçen ay|rendimiento este mes y mes pasado|результативность этот месяц и прошлый месяц|表现本月和上月",
      ),
      [
        { start: "2026-12-01", end: today },
        { start: "2026-11-01", end: "2026-11-30" },
      ],
      "UTC",
      ["tradingStatistics", "winRate", "netPnl"],
    );
    const recent = word(
      "last 30 days|۳۰ روز اخیر|آخر ٣٠ يوم|son 30 gün|últimos 30 días|последние 30 дней|最近30天",
    );
    const hours = word(
      "09:00 to 12:00|از ساعت ۹ تا ۱۲|من الساعة ٩ إلى ١٢|saat 09:00 ile 12:00|de 09:00 a 12:00|с 09:00 до 12:00|从09:00到12:00",
    );
    for (const z of zones) {
      await check(
        wr + " " + prior + " " + hours,
        [{ ...day(yesterday), clock: [540, 720] }],
        z,
      );
      await check(
        wr + " " + recent + " 22:00–02:00",
        [{ start: "2026-11-19", end: today, clock: [1320, 120] }],
        z,
      );
      await check(
        wr + " " + gold + " " + recent + " 14:30–16:45",
        [
          {
            start: "2026-11-19",
            end: today,
            symbol: "XAUUSD",
            clock: [870, 1005],
          },
        ],
        z,
      );
    }
    for (const [date, z] of [
      ["2026-03-08", zones[3]],
      ["2026-11-01", zones[3]],
      ["2026-03-29", zones[2]],
      ["2026-10-25", zones[2]],
    ]) {
      await check(wr + " " + date, [day(date)], z);
      await check(
        wr + " " + date + " 01:00–03:00",
        [{ ...day(date), clock: [60, 180] }],
        z,
      );
    }
    await check(wr + " " + prior + " 9 AM to 12 PM", [
      { ...day(yesterday), clock: [540, 720] },
    ]);
    await check(
      wr +
        " " +
        prior +
        " " +
        word(
          "before 10:00|قبل از ساعت ۱۰|قبل الساعة ١٠|10:00'dan önce|antes de las 10:00|до 10:00|10:00之前",
        ),
      [{ ...day(yesterday), clock: [0, 600] }],
    );
    await check(
      wr +
        " " +
        prior +
        " " +
        word(
          "after 15:00|بعد از ساعت ۱۵|بعد الساعة ١٥|15:00'ten sonra|después de las 15:00|после 15:00|15:00之后",
        ),
      [{ ...day(yesterday), clock: [900, 1440] }],
    );
    await check(
      wr +
        " " +
        word(
          "last 5 trades|۵ معامله آخر|آخر ٥ صفقات|son 5 işlem|últimas 5 operaciones|последние 5 сделок|最近5笔交易",
        ) +
        " BUY AAPL",
      [{ limit: 5, symbol: "AAPL", direction: "BUY" }],
    );
    await check(
      wr +
        " " +
        word(
          "strategy Wave|استراتژی Wave|استراتيجية Wave|strateji Wave|estrategia Wave|стратегия Wave|策略 Wave",
        ) +
        " SELL",
      [{ strategy: wave, direction: "SELL" }],
    );
    await check(
      wr +
        " " +
        word(
          "playbook Peak|پلی بوک Peak|دليل التداول Peak|playbook Peak|playbook Peak|плейбук Peak|交易手册 Peak",
        ) +
        " " +
        prior,
      [{ book: peak, ...day(yesterday) }],
    );
    if (language === "fa") {
      await check(
        "نرخ برد معاملات طلا در ۳۰ روز اخیر بین ساعت ۹ تا ۱۲ صبح.",
        [
          {
            start: "2026-11-19",
            end: today,
            symbol: "XAUUSD",
            clock: [540, 720],
          },
        ],
        "Europe/Istanbul",
      );
      await check(
        "سود معاملات ژانویه ۲۰۲۵",
        [{ start: "2025-01-01", end: "2025-01-31" }],
        "Europe/Istanbul",
        ["netPnl"],
      );
      await check(
        "عملکرد سه ماهه دوم ۲۰۲۶",
        [{ start: "2026-04-01", end: "2026-06-30" }],
        "UTC",
        ["tradingStatistics", "winRate", "netPnl"],
      );
      await check("نرخ برد طلا در سال ۱۴۰۴ شمسی", []);
      await check("نرخ برد طلا قبل از ۱۴۰۵/۰۹/۱۰", []);
    }
    if (language === "en") {
      await check("win rate from 2026-12-01", [{ start: "2026-12-01" }]);
      await check(
        "January 2025 performance",
        [{ start: "2025-01-01", end: "2025-01-31" }],
        "UTC",
        ["tradingStatistics", "winRate", "netPnl"],
      );
      await check(
        "Q1 2025",
        [{ start: "2025-01-01", end: "2025-03-31" }],
        "UTC",
        ["tradingStatistics", "winRate", "netPnl"],
      );
      await check("win rate before 01/12/2026", []);
      await check("win rate yesterday and", []);
    }
    if (language === "tr")
      await check(
        "2025 yılında kazanma oranım",
        [{ start: "2025-01-01", end: "2025-12-31" }],
        "Europe/Istanbul",
      );
    const label = word("symbol|نماد|رمز|sembol|símbolo|символ|品种");
    await check(wr + " " + label + " IN " + prior, [
      { ...day(yesterday), symbol: "IN" },
    ]);
    await check(
      wr +
        " " +
        word(
          "account North|حساب North|حساب North|hesap North|cuenta North|счёт North|账户 North",
        ) +
        " AAPL " +
        prior,
      [{ ...day(yesterday), symbol: "AAPL" }],
      "UTC",
      ["winRate"],
      null,
    );
    await check(
      wr +
        " " +
        word(
          "account South|حساب South|حساب South|hesap South|cuenta South|счёт South|账户 South",
        ) +
        " AAPL " +
        prior,
      [],
    );
    await check(wr + " " + label + " MISSING " + prior, []);
    await check(
      wr +
        " " +
        word(
          "strategy Unknown|استراتژی ناشناس|استراتيجية مجهولة|strateji Unknown|estrategia Unknown|стратегия Unknown|策略 Unknown",
        ) +
        " " +
        prior,
      [],
    );
    for (const bad of [
      "PRIVATE",
      "OTHER",
      "AAPL.bad",
      "ZZZZZ",
      "2026-02-30",
      "1404",
      "25:01–27:00",
      "09:00–09:00",
      "AAPL " + and + " UNKNOWN",
      "Q5 2026",
      "123 trades",
      "AAPL TSLA",
      "Sharpe",
    ])
      await check(wr + " " + prior + " " + bad, []);
    await check(wr + " BTC", [], "Europe/London", ["winRate"], null);
    console.log("Checked", language, good, clarified);
  }
  if (failures.length) console.error(failures.join("\n"));
  assert.equal(failures.length, 0);
  assert(good >= 350);
  assert.equal(await db.aiDailyUsage.count({ where: { userId } }), 0);
  console.log(
    "PASS",
    good,
    "numeric scenarios,",
    clarified,
    "clarifications,",
    unique.size,
    "total, zero calls, usage events, credits or provider cost",
  );
}
main().finally(async () => {
  mock.timers.reset();
  await db.$disconnect();
});
