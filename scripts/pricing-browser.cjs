// Read-only pricing checks. Preview and live use fresh browsers without account cookies.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const live = process.argv.includes("--live"),
  fa = process.argv.includes("--rtl");

const base = live ? "https://inguardy.com" : "http://127.0.0.1:3186";
const dir = process.env.PRICING_SCREENSHOTS;
const widths = [320, 360, 390, 430, 768, 1024, 1366, 1440, 1920];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function run(b) {
  const ctx = await b.newContext({
    viewport: { width: 1440, height: 980 },
    reducedMotion: "reduce",
  });
  function checkCatalog(data) {
    assert(data.enabled);
    assert(!data.member);
    assert.equal(data.guide.assessment, 15);
    assert.equal(data.guide.placement, 20);
    assert.equal(data.plans.length, 8);
  }
  checkCatalog(await (await ctx.request.get(base + "/api/billing")).json());
  await ctx.addInitScript(
    (lang) => {
      localStorage.setItem("inguardy-pricing-language", lang);
      localStorage.setItem("inguardy-pricing-theme", "light");
    },
    fa ? "fa" : "en",
  );
  const p = await ctx.newPage();
  p.setDefaultTimeout(30000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message.slice(0, 120)));
  async function visit(path) {
    await p.goto(base + path, {
      waitUntil: "domcontentloaded",
      timeout: 90000,
    });
    await p
      .locator("#pricing article[data-kind=coach]")
      .waitFor({ timeout: 90000 });
    await p.evaluate(() => document.fonts.ready);
    await p
      .locator("nextjs-portal")
      .evaluateAll((nodes) =>
        nodes.forEach((el) => (el.style.visibility = "hidden")),
      );
  }
  const pricing = p.locator("#pricing"),
    buttons = pricing.locator("[role=group] button");
  const shot = async (name, all = false) => {
    if (!dir) return;
    fs.mkdirSync(dir, { recursive: true });
    await p.screenshot({
      path: dir + "/" + (fa ? "rtl-" : "") + name + ".png",
      animations: "disabled",
      fullPage: all,
    });
  };
  await visit("/subscribe");
  assert.equal(await pricing.locator("article").count(), 3);
  assert.equal(await buttons.nth(2).getAttribute("aria-pressed"), "true");
  // A cache refresh can occur between the public probe and navigation.
  // Compare each card with the catalog actually served to this page.
  const [response] = await Promise.all([
    p.waitForResponse(r => r.url() === base + "/api/billing" && r.request().method() === "GET"),
    visit("/pricing"),
  ]);
  assert.equal(response.status(), 200);
  const catalog = await response.json();
  checkCatalog(catalog);
  assert.equal(await pricing.getAttribute("dir"), fa ? "rtl" : "ltr");
  assert.equal(await buttons.nth(2).getAttribute("aria-pressed"), "true");
  assert.equal(await pricing.locator("article").count(), 3);
  assert.equal(await pricing.locator('a[href*="/assessment"]').count(), 2);
  for (const [i, days] of [30, 90, 180, 365].entries()) {
    await buttons.nth(i).click();
    assert.equal(await buttons.nth(i).getAttribute("aria-pressed"), "true");
    const link = "/premium?days=" + days + "&plan=";
    for (const [kind, tier] of [
      ["coach", "COACH"],
      ["full", "FULL_PATH"],
    ]) {
      const card = pricing.locator('[data-kind="' + kind + '"]');
      assert.equal(
        await card.locator("a").first().getAttribute("href"),
        link + tier + "_" + days + "D" + (fa ? "&lang=fa" : ""),
      );
      const plan = catalog.guide.plans[tier + "_" + days + "D"];
      const courses = ["foundations", "technical"].filter((k) => plan[k]);
      const sum = (k) => courses.reduce((total, course) => {
        const quiz = course === "technical" ? "technicalQuiz" : "foundationQuiz";
        if (k === "quizzes" && plan.access[quiz] === "disabled") return total;
        return total + catalog.guide[course][k];
      }, 0);
      const omitted = fa ? "—ندارد" : "—Not included";
      const stats = (await card.locator("dl dd").allTextContents()).map(s=>s.replace(/[\u06f0-\u06f9]/g,n=>String(n.charCodeAt(0)-0x6f0)));
      assert.equal(stats.length, 7);
      assert(
        stats[0].includes(String(plan.credits.daily ?? plan.credits.monthly)),
      );
      assert(stats[1].includes(String(plan.runs)));
      assert(stats[2].includes(String(plan.historyYears)));
      assert.deepEqual(
        stats.slice(3, 6),
        ["videos", "modules", "quizzes"].map((k) => sum(k) === 0 ? omitted : String(sum(k))),
      );
      const mins = Math.round(sum("durationMs") / 60000);
      const h = Math.floor(mins / 60), m = mins % 60;
      const duration = fa
        ? [h && h + " ساعت", (m || !h) && m + " دقیقه"].filter(Boolean).join(" و ")
        : h + "h " + m + "m";
      assert.equal(stats[6], sum("durationMs") === 0 ? omitted : duration);
      if (!fa) {
        const text = (await card.textContent()).toLowerCase();
        const [price, monthly, save] =
          kind === "coach"
            ? [
                [49, 129, 239, 419],
                [49, 43, 39.83, 34.92],
                ["", "$18 (12%)", "$55 (19%)", "$169 (29%)"],
              ]
            : [
                [149, 399, 749, 1299],
                [149, 133, 124.83, 108.25],
                ["", "$48 (11%)", "$145 (16%)", "$489 (27%)"],
              ];
        assert(text.includes("$" + price[i].toLocaleString("en-US")), text);
        assert(text.includes("$" + monthly[i] + "/month equivalent"), text);
        assert(i ? text.includes(save[i]) : !text.includes("save "), text);
        assert.equal(
          text.includes("most popular"),
          kind === "coach" && days === 180,
        );
        assert(
          !/increased ai credits|ai trading mentor|advanced strategy optimizer|upgrade whenever/.test(
            text,
          ),
        );
      }
    }
  }
  console.log("PASS 8 prices, discounts, equivalents, credits, links");
  await visit("/pricing");
  assert.equal(await buttons.nth(3).getAttribute("aria-pressed"), "true");
  await visit("/pricing?plan=FULL_PATH_90D");
  assert.equal(await buttons.nth(1).getAttribute("aria-pressed"), "true");
  await visit("/pricing?days=180");
  await p.evaluate(() => scrollTo(0, 0));
  await wait(250);
  await shot("desktop");
  await shot("full-1440", true);
  const toggle = pricing.locator("button[aria-controls=features]");
  await toggle.focus();
  await p.keyboard.press("Enter");
  await pricing.locator("table").waitFor();
  const groups = pricing.locator("tbody");
  assert.equal(await groups.count(), 11);
  assert((await pricing.locator("th[scope=row]").count()) >= 60);
  const search = pricing.locator("input[type=search]"),
    diff = pricing.locator("input[type=checkbox]");
  const initial = await pricing.locator("tbody tr").count();
  await search.fill("zzzz");
  assert.equal(await groups.count(), 0);
  await search.press("Escape");
  await search.fill(fa ? "بک‌تست" : "Backtest");
  assert((await groups.count()) > 0);
  assert((await pricing.locator("tbody tr").count()) < initial);
  await search.fill("");
  await diff.press("Space");
  assert(await diff.isChecked());
  assert((await pricing.locator("tbody tr").count()) < initial);
  assert((await pricing.locator("tbody tr").count()) > 2);
  await diff.uncheck();
  const all = pricing.getByRole("button", {
    name: fa ? "بستن همه" : "Collapse all",
  });
  await all.press("Enter");
  assert.equal(await pricing.locator("tbody tr").count(), 11);
  await pricing
    .getByRole("button", { name: fa ? "باز کردن همه" : "Expand all" })
    .press("Enter");
  assert.equal(await pricing.locator("tbody tr").count(), initial);
  assert.equal(
    await pricing
      .locator("thead th")
      .first()
      .evaluate((el) => getComputedStyle(el).position),
    "sticky",
  );
  console.log(
    "PASS search, reset, differences, collapse, expand, sticky, " +
      (initial - 11) +
      " features",
  );
  const group = groups.first().locator("button").first();
  await group.focus();
  await p.keyboard.press("Space");
  assert.equal(await groups.first().locator("tr").count(), 1);
  await group.click();
  const info = pricing.locator("th[scope=row] button").first();
  await info.focus();
  await p.keyboard.press("Enter");
  assert.equal(await info.getAttribute("aria-expanded"), "true");
  await p.keyboard.press("Escape");
  assert.equal(await info.getAttribute("aria-expanded"), "false");
  const faq = pricing.locator("section details");
  const full = catalog.guide.plans.FULL_PATH_180D;
  const certificate = full.technical && full.access?.certificate !== "disabled";
  assert.equal(await buttons.nth(2).getAttribute("aria-pressed"), "true");
  assert(!catalog.guide.protectedFull);
  const questions = await faq.locator("summary").allTextContents();
  assert.equal(questions.length, certificate ? 12 : 11);
  assert.equal(new Set(questions).size, questions.length);
  assert.equal(questions.includes(fa ? "چطور گواهی دریافت کنم؟" : "How do I receive my certificate?"), certificate);
  const renewal = faq.filter({ hasText: fa ? "آیا اشتراک خودکار تمدید می‌شود؟" : "Will my subscription renew automatically?" });
  assert.equal(await renewal.count(), 1);
  assert.match(await renewal.locator("p").textContent(), fa ? /^خیر.*دستی/ : /^No\..*Renew manually/);
  console.log("PASS FAQ, manual renewal and certificate visibility", questions.length, certificate);
  await faq.nth(1).locator("summary").click();
  assert.equal(await faq.nth(1).evaluate((item) => item.open), true);
  const mode = pricing.locator("button[aria-label]").first();
  for (const theme of ["light", "dark"]) {
    if (theme === "dark") await mode.click();
    assert.equal(
      await pricing.evaluate((el) =>
        getComputedStyle(el).getPropertyValue("--night").trim(),
      ),
      theme === "dark" ? "1" : "0",
    );
    for (const width of widths) {
      await p.setViewportSize({ width, height: width < 500 ? 844 : 980 });
      await p.evaluate(() => scrollTo(0, 0));
      await wait(85);
      const size = await pricing.evaluate((root) => {
        const cards = [...root.querySelectorAll("article")];
        const bounds = cards.map((c) => c.getBoundingClientRect());
        return {
          width: document.documentElement.scrollWidth,
          overflow: [
            ...root.querySelectorAll("button,summary,a,article,td,th,table"),
          ]
            .filter(
              (el) =>
                el.clientWidth > 0 &&
                ((el.scrollWidth - el.clientWidth > 3 &&
                  getComputedStyle(el).display !== "inline") ||
                  el.getBoundingClientRect().right > innerWidth + 1 ||
                  el.getBoundingClientRect().left < -1),
            )
            .map((el) => el.tagName + " " + el.textContent.slice(0, 22))
            .slice(0, 8),
          top: bounds.map((c) => Math.round(c.top)),
          actions: cards.map((c) =>
            Math.round(c.querySelector("a").getBoundingClientRect().top),
          ),
          active: Math.abs(
            root.querySelector("[role=group]>span").getBoundingClientRect().x -
              root.querySelector("[aria-pressed=true]").getBoundingClientRect()
                .x,
          ),
        };
      });
      console.log(theme, width, JSON.stringify(size));
      assert(
        size.width <= width + 2 &&
          size.overflow.length === 0 &&
          size.active < 2,
      );
      assert(
        width >= 1024
          ? new Set(size.actions).size === 1
          : new Set(size.top).size === 3,
      );
      if (width === 390 || width === 1440) {
        await shot(theme + "-" + width);
        await toggle.click();
        await p.evaluate(() => scrollTo(0, 0));
        await shot(theme + "-page-" + width, true);
        await toggle.click();
        await p
          .locator("#features")
          .evaluate((el) =>
            window.scrollTo(
              0,
              el.getBoundingClientRect().top + window.scrollY - 88,
            ),
          );
        await wait(300);
        await shot(theme + "-comparison-" + width);
        if (theme === "light" && width === 1440 && dir && !fa)
          await pricing
            .locator("table")
            .screenshot({ path: dir + "/table.png" });
      }
    }
    if (process.env.AXE_SOURCE) {
      await p.addScriptTag({ path: process.env.AXE_SOURCE });
      const results = await p.evaluate(async () =>
        (
          await window.axe.run(document.querySelector("#pricing"), {
            runOnly: ["wcag2a", "wcag2aa", "wcag21aa"],
          })
        ).violations.map((v) => [
          v.id,
          v.nodes.length,
          v.nodes[0]?.failureSummary,
        ]),
      );
      console.log("axe", theme, JSON.stringify(results));
    }
  }
  assert.deepEqual(errors, []);
  if (!fa) {
    await visit("/#pricing");
    assert.equal(await buttons.nth(2).getAttribute("aria-pressed"), "true");
    await pricing
      .locator('[data-kind=free] a[href="/assessment"]')
      .first()
      .click();
    await p.waitForURL(
      (u) =>
        u.pathname === "/login" &&
        u.searchParams.get("redirect") === "/assessment",
    );
    await p.locator('a[href^="/sign-up"]').first().waitFor();
    assert(
      (
        await p.locator('a[href^="/sign-up"]').first().getAttribute("href")
      ).includes("redirect=%2Fassessment"),
    );
    for (const tier of ["COACH", "FULL_PATH"])
      for (const days of [30, 90, 180, 365]) {
        const slug = tier + "_" + days + "D";
        const r = await ctx.request.get(base + "/premium?plan=" + slug, {
          maxRedirects: 0,
        });
        assert.equal(r.status(), 307);
        assert.equal(
          new URL(r.headers().location, base).searchParams.get("redirect"),
          "/premium?days=" + days + "&plan=" + slug,
        );
      }
    console.log("PASS homepage, login, signup and all 8 deep link redirects");
  }
}
(async () => {
  const b = await chromium.launch({
    channel: process.env.PRICING_BROWSER || "chrome",
  });
  try {
    await run(b);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
