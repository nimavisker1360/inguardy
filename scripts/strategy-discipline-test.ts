import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import { chromium, request } from "playwright-core";
import { prisma } from "@/lib/prisma";
import { billedRequest } from "@/server/ai/meter";
import { journal } from "@/server/discipline/data";
import { coach, evidence } from "@/server/discipline/coach";
import { defaults, aggregate, monday } from "@/lib/discipline/analytics";

const url = new URL(process.env.DATABASE_URL!);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/discipline_test");
const base = process.env.BETTER_AUTH_URL!;
assert.equal(new URL(base).hostname, "127.0.0.1");
const api = base + "/api/journal/analytics/discipline";
const ids: string[] = [],
  plans: string[] = [];
async function fixture(access: boolean) {
  const plan = await prisma.plan.create({
    data: {
      name: "Test",
      slug: randomUUID(),
      durationDays: 10,
      priceUSDT: 1,
      aiAnalysis: access,
      advancedAnalytics: access,
    },
  });
  plans.push(plan.id);
  const token = randomUUID(),
    expiresAt = new Date(Date.now() + 3600000);
  const user = await prisma.user.create({
    data: {
      email: randomUUID() + "@example.invalid",
      name: "SD QA",
      emailVerified: true,
      accountSetupPromptHandledAt: new Date(),
      sessions: { create: { token, expiresAt } },
      subscriptions: { create: { planId: plan.id, status: "ACTIVE", startedAt: new Date(), expiresAt } },
    },
  });
  ids.push(user.id);
  const signature = createHmac("sha256", process.env.BETTER_AUTH_SECRET!).update(token).digest("base64");
  return {
    id: user.id,
    cookie: {
      name: "better-auth.session_token",
      url: base,
      value: encodeURIComponent(token + "." + signature),
    },
  };
}
async function test() {
  const owner = await fixture(true),
    other = await fixture(true),
    basic = await fixture(false);
  const userId = owner.id;
  const usd = await prisma.tradingAccount.create({ data: { userId, name: "Practice", currency: "USD" } });
  const eur = await prisma.tradingAccount.create({ data: { userId, name: "London", currency: "EUR" } });
  const foreign = await prisma.tradingAccount.create({
    data: { userId: other.id, name: "Secret", currency: "JPY" },
  });
  const book = await prisma.playbookStrategy.create({
    data: {
      name: "Breakout",
      version: 2,
      userId,
      riskPerTrade: 1,
      maxTradesPerDay: 2,
      rules: { create: { section: "ENTRY", title: "Entry signal" } },
    },
  });
  const openedAt = new Date(Date.parse(monday(Date.now())) + 3600000);
  const runId = randomUUID();
  const edition = await prisma.playbookEdition.create({
    data: { userId, strategyId: book.id, version: 1, snapshot: { name: "Breakout", rules: [] } },
  });
  await prisma.aiBacktestJob.create({
    data: {
      userId,
      id: runId,
      kind: "run",
      status: "completed",
      requestKey: runId,
      input: {
        rules: {
          symbol: "EURUSD",
          timeframe: "M5",
          dataSource: { kind: "csv" },
          accountCurrency: "USD",
          startDate: "2026-11-01",
          endDate: "2026-11-10",
          commission: 1,
          spread: 2,
          slippage: 0,
          priceBasis: "mid",
        },
      },
      output: {
        dataset: {
          label: "Test CSV",
          main: { candles: [], start: Date.parse("2026-11-01"), end: Date.parse("2026-11-11") },
        },
        main: {
          equity: [],
          skipped: [],
          trades: [{ net: 20 }, { net: -10 }],
          metrics: {
            count: 2,
            winRate: 50,
            profitFactor: 2,
            expectancy: 5,
            averageR: 0.5,
            balanceDrawdown: 10,
            meanMinutes: 25,
          },
        },
      },
    },
  });
  await prisma.playbookSimulation.create({ data: { editionId: edition.id, kind: "manual", runId } });
  const common = {
    userId,
    accountId: usd.id,
    playbookId: book.id,
    openedAt,
    direction: "BUY" as const,
    symbol: "EURUSD",
    timeframe: "M5",
    session: "London",
    status: "CLOSED" as const,
    profitLoss: 22,
    riskAmount: 10,
    commission: -1,
    swap: -1,
    balanceAtOpen: 1000,
  };
  const rule = {
    id: "entry",
    title: "Entry signal",
    isRequired: true,
    isCritical: false,
    allowNA: true,
    section: "Entry",
    sources: ["Breakout · v1 · Strategy"],
    expectedAnswer: "YES",
    answer: "YES",
  };
  const risk = {
    ...rule,
    id: "risk",
    title: "Risk limit",
    section: "Risk",
    isCritical: true,
    answer: "NO",
    expectedAnswer: "NO",
  };
  for (let i = 0; i < 5; i++) {
    const start = new Date(+openedAt + 3600000 * i);
    const data = {
      ...common,
      openedAt: start,
      closedAt: new Date(+start + 1800000),
      profitLoss: i < 2 ? -8 : 22,
      riskAmount: i === 2 ? 20 : 10,
    };
    const t = await prisma.trade.create({ data });
    if (i === 4) continue;
    await prisma.checklistRun.create({
      data: {
        userId,
        accountId: usd.id,
        tradeId: t.id,
        playbookId: book.id,
        playbookName: "Breakout",
        strategyVersion: i < 2 ? 1 : 2,
        strategySnapshot: { riskPerTrade: 1, maxTradesPerDay: 2 },
        templateName: "Execution",
        symbol: "EURUSD",
        direction: "BUY",
        timeframe: "M5",
        session: "London",
        rules: [
          { ...rule, title: i === 1 ? "Changed definition" : "Entry signal" },
          i === 2 ? { ...risk, answer: "YES" } : risk,
          { ...rule, id: "mood", title: "Calm", section: "Psychology", answer: "YES" },
          { ...rule, id: "prep", title: "Prepared", sources: ["Execution"], answer: i === 1 ? "NA" : "YES" },
        ],
        status: "completed",
        outcome: "JOURNALED",
        completed: true,
        criticalFailures: i === 2 ? 1 : 0,
        checkedAt: new Date(+start + (i === 3 ? 1 : -1)),
      },
    });
    if (!i)
      await prisma.tradeStrategyReview.create({
        data: {
          tradeId: t.id,
          strategyId: book.id,
          strategyVersion: 1,
          ruleReviews: {
            create: {
              originalRuleId: "entry",
              ruleTitleSnapshot: "Entry signal",
              ruleSectionSnapshot: "ENTRY",
              status: "VIOLATED",
            },
          },
        },
      });
  }
  await prisma.trade.create({ data: { ...common, accountId: eur.id, riskAmount: 0, playbookId: null } });
  await prisma.trade.create({ data: { ...common, status: "CANCELLED" } });
  await prisma.trade.create({
    data: { ...common, userId: other.id, accountId: foreign.id, playbookId: null, symbol: "PRIVATE" },
  });
  const { all } = await journal(userId);
  assert.equal(all.length, 6);
  assert.equal(all.find((t) => t.accountId === eur.id)?.r, null);
  assert.equal(aggregate(all, defaults).overview.net, null);
  const trades = all.filter((t) => t.book === book.id),
    d = aggregate(trades, defaults);
  assert.equal(d.overview.net, 40);
  assert.equal(d.overview.drawdown, 20);
  assert.equal(d.overview.profitFactor, 3);
  assert.equal(d.overview.critical, 1);
  assert.equal(d.overview.preTrade, 75);
  assert.equal(d.overview.score, 92.5);
  assert.equal(d.overview.coverage, 76);
  assert.equal(d.rules.length, 5);
  assert.equal(d.rules[0].failed, 1);
  assert.equal(d.rules[0].passed, 3);
  assert.deepEqual(
    d.comparison.map((g) => g.total),
    [2, 0, 1, 1, 1],
  );
  const facts = evidence(all, trades, defaults);
  // The fifth trade is missing a frozen limit. Only entries three and four are measurable breaches.
  assert.deepEqual(facts.find((f) => f.topic === "limit")?.values, { exceeded: 2, measured: 4 });
  assert.equal(facts.find((f) => f.topic === "risk")?.values.exceeded, 1);
  assert.equal(facts.find((f) => f.topic === "losses")?.values["violation %"], 100);
  console.log(
    "PASS PostgreSQL projection, fees, mixed accounts, deduplication, version identity, risk, loss and daily limits",
  );
  const sample = Array.from({ length: 12 }, (_, i) => ({
    ...trades[i % trades.length],
    id: "private-trade-" + i,
    rules: trades.find((t) => t.rules.length)!.rules,
  }));
  const candidateFacts = evidence(sample, sample, defaults);
  const original = globalThis.fetch,
    key = process.env.OPENAI_API_KEY;
  let calls = 0;
  try {
    process.env.OPENAI_API_KEY = "local-test-only";
    globalThis.fetch = async (url, options) => {
      calls++;
      assert.equal(String(url), "https://api.openai.com/v1/responses");
      const body = JSON.parse(String(options?.body));
      assert.equal(body.store, false);
      assert.equal(body.text.format.strict, true);
      const prompt = body.input[0].content;
      for (const secret of [userId, usd.id, "Entry signal", "private-trade-", "Breakout"])
        assert.ok(!prompt.includes(secret));
      const pick = {
        summary: 0,
        strength: candidateFacts.findIndex((f) => f.tone === "strength"),
        weakness: candidateFacts.findIndex((f) => f.tone === "weakness"),
        priority: 0,
        plan: 0,
        checklist: 0,
      };
      return Response.json({
        status: "completed",
        usage:{input_tokens:100,output_tokens:90},
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(pick) }] }],
      });
    };
    assert.equal((await coach(userId, facts, true)).source, "insufficient");
    assert.equal(calls, 0);
    const res=await billedRequest(new Request(base,{method:"POST"}), async()=>
      Response.json(await coach(userId,candidateFacts,true)));
    assert.equal((await res.json()).source,"OpenAI");
    assert.equal(calls, 1);
    console.log("PASS OpenAI contract with local mock, quota, evidence references and data minimization");
  } finally {
    globalThis.fetch = original;
    if (key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = key;
  }
  if (process.argv.includes("--db-only")) return;
  const ctx = await request.newContext();
  const get = (path: string, c = owner) =>
    ctx.get(api + path, { headers: { cookie: c.cookie.name + "=" + c.cookie.value } });
  assert.equal((await ctx.get(api)).status(), 401);
  assert.equal((await get("", basic)).status(), 403);
  const response = await get("?book=" + book.id);
  assert.equal(response.status(), 200);
  const payload = await response.json();
  assert.equal(payload.analysis.overview.score, 92.5);
  assert.ok(!JSON.stringify(payload).includes("PRIVATE"));
  assert.equal((await (await get("?accountId=" + usd.id, other)).json()).analysis.overview.total, 0);
  const sim = "?book=" + book.id + "&simulation=" + runId;
  assert.equal((await get(sim, other)).status(), 404);
  const testRun = await (await get(sim)).json();
  assert.equal(testRun.frequency, 0.2);
  assert.equal(testRun.drawdown, 10);
  assert.equal(testRun.minutes, 25);
  const post = (data: object) =>
    ctx.post(api, { data, headers: { cookie: owner.cookie.name + "=" + owner.cookie.value } });
  assert.equal((await post({ action: "coach", filters: { userId: other.id } })).status(), 400);
  assert.equal((await post({ action: "policy", version: 1, settings: {} })).status(), 400);
  const { version, ...settings } = defaults;
  const change = { action: "policy", version, settings: { ...settings, criticalCap: 40 } };
  const results = await Promise.all([post(change), post(change)]);
  assert.deepEqual(results.map((r) => r.status()).sort(), [200, 409]);
  assert.equal((await (await get("?book=" + book.id)).json()).analysis.overview.score, 40);
  assert.equal((await (await get("", other)).json()).policy.version, 1);
  const unlinked = all.find((t) => t.accountId === eur.id)!;
  const legacy = await prisma.tradeChecklist.create({
    data: {
      tradeId: unlinked.id,
      titleSnapshot: "Legacy review",
      answers: {
        create: {
          titleSnapshot: "Over limit?",
          sectionSnapshot: "Risk",
          expectedAnswerSnapshot: "NO",
          checked: false,
          answeredAt: new Date(),
          isCriticalSnapshot: true,
        },
      },
    },
    include: { answers: true },
  });
  const isolated = async () => (await (await get("?accountId=" + eur.id)).json()).analysis;
  assert.equal((await isolated()).rules[0].unanswered, 1);
  const answer = async (recordedAnswer: string | null, actor = owner) =>
    ctx.patch(base + "/api/journal/trades/" + unlinked.id + "/checklists/" + legacy.id, {
      headers: { cookie: actor.cookie.name + "=" + actor.cookie.value },
      data: { answers: [{ id: legacy.answers[0].id, recordedAnswer }] },
    });
  assert.equal((await answer("YES", other)).status(), 404);
  assert.equal((await answer("NO")).status(), 200);
  assert.equal((await isolated()).overview.compliance, 100);
  assert.equal((await answer("YES")).status(), 200);
  assert.equal((await isolated()).overview.critical, 1);
  assert.equal((await answer(null)).status(), 200);
  assert.equal((await isolated()).overview.critical, null);
  console.log("PASS legacy unchecked, explicit expected NO, failure, clearing and ownership");
  console.log("PASS guest and subscription gates, owner isolation, backtests and competing policy writes");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(16000);
  try {
    await page.context().addCookies([owner.cookie]);
    await page.goto(base + "/journal/playbooks/" + book.id, { waitUntil: "domcontentloaded" });
    const button = (name: string) => page.getByRole("button", { name, exact: true }).first().click();
    const wait = (text: string) => page.getByText(text, { exact: true }).first().waitFor();
    const check = async (name: string) => {
      await page.waitForTimeout(350);
      await page.screenshot({ path: ".runtime/strategy-analytics/" + name + ".png" });
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        name + " overflow",
      );
    };
    await wait("Discipline Score");
    await check("desktop");
    await button("Performance");
    await page.locator(".sd-chart svg.recharts-surface").first().waitFor();
    assert.equal(await page.locator(".sd-chart").count(), 10);
    await check("charts");
    await button("Discipline");
    await wait("Most Frequently Violated Rules");
    await button("Risk limit");
    await wait("Trades · 4");
    await button("Backtests");
    await wait("Test CSV");
    await button("Versions");
    await wait("Live results by strategy version");
    await button("AI Coach");
    await button("Analyze discipline");
    await wait("Insufficient reviewed trades");
    await button("Weekly Report");
    await button("Generate & save");
    await page
      .getByText(/policy v2/)
      .first()
      .waitFor();
    assert.equal((await (await get("?archive=0", other)).json()).items.length, 0);
    const stored = (await (await get("?archive=0")).json()).items[0].snapshot;
    assert.equal(stored.total, 5);
    assert.equal(stored.score, 40);
    assert.equal(stored.critical, 1);
    assert.equal((await post({ ...change, version: 2, settings })).status(), 200);
    assert.equal((await (await get("?archive=0")).json()).items[0].snapshot.score, 40);
    assert.equal((await (await get("?book=" + book.id)).json()).analysis.overview.score, 92.5);
    await page.goto(base + "/journal/analytics/discipline", { waitUntil: "domcontentloaded" });
    await wait("Discipline Score");
    await page.setViewportSize({ width: 375, height: 820 });
    await check("mobile");
    await page.getByText(/Filters · UTC/).click();
    await page.getByRole("combobox", { name: "Trading Account" }).selectOption(usd.id);
    await page
      .getByText(/P&L measured on 5 closes/)
      .first()
      .waitFor();
    await page.getByRole("combobox", { name: "Strategy Version" }).selectOption("2");
    await page
      .getByText(/P&L measured on 2 closes/)
      .first()
      .waitFor();
    await check("mobile-filters");
    await page.goto(base + "/dashboard", { waitUntil: "domcontentloaded" });
    await wait("Trading Discipline");
    assert.deepEqual(errors, []);
    console.log(
      "PASS desktop & mobile E2E, charts, drill-down, coaching, weekly persistence, account and version filters, dashboard",
    );
  } catch (e) {
    console.log(page.url(), errors, (await page.locator("body").innerText()).slice(-900));
    await page.screenshot({ path: ".runtime/strategy-analytics/failure.png" });
    throw e;
  } finally {
    await browser.close();
    await ctx.dispose();
  }
}
test()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.plan.deleteMany({ where: { id: { in: plans } } });
    await prisma.$disconnect();
  });
