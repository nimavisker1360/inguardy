const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
const token = process.env.LOCAL_MARKET_TEST_SESSION;
assert(token, "Use an isolated signed test session on loopback.");
const url = "http://127.0.0.1:3338",
  symbol = process.argv[2] || "XAUUSD";
const prompt =
  "روی طلای پنج دقیقه‌ای زمانی که EMA 9 از پایین EMA 21 را به سمت بالا قطع کرد و کندل بسته شد، در ابتدای کندل بعدی وارد خرید شو. حد ضرر ۳ دلار و حد سود ۶ دلار فاصله قیمتی باشد. حجم معامله ۰.۱ لات باشد. فقط بین ساعت ۸ صبح تا ۴ عصر لندن وارد معامله شو. تا زمانی که معامله باز است وارد معامله جدید نشو. بعد از پایان سشن معامله باز را تا رسیدن به حد سود یا ضرر نگه دار.";
async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width: 1360, height: 980 } });
  const page = await context.newPage(),
    errors = [];
  page.setDefaultTimeout(80000);
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 220)));
  page.on("response", (r) => {
    if (r.url().includes("/api/backtest") && r.status() >= 400) console.log("HTTP", r.status());
  });
  try {
    assert.equal((await context.request.get(url + "/api/backtest/ai")).status(), 401);
    await context.addCookies([{ name: "better-auth.session_token", url, value: token }]);
    assert.equal((await context.request.get(url + "/api/admin/market-history")).status(), 403);
    const path = url + "/dashboard/backtest/ai";
    await page.goto(path, { waitUntil: "domcontentloaded" });
    const desc = page.locator("#describe");
    await desc.waitFor();
    if (symbol !== "XAUUSD") {
      const option = await desc.locator("option").filter({ hasText: symbol }).first().getAttribute("value");
      await desc.locator("select").filter({ hasText: symbol }).first().selectOption(option);
    }
    await desc.getByText("Available · Verified", { exact: true }).waitFor();
    assert.equal(await desc.getByLabel(/Historical data source|منبع تاریخچه/i).inputValue(), "inguardy");
    console.log(
      symbol,
      "available",
      await desc.locator("input[type=date]").evaluateAll((els) => els.map((e) => e.value)),
    );
    await desc
      .locator("textarea")
      .first()
      .fill(
        symbol.endsWith("USD") && ["EURUSD", "GBPUSD"].includes(symbol)
          ? prompt.replace("طلای", symbol).replace("۳ دلار", "۰.۰۰۱۵").replace("۶ دلار", "۰.۰۰۳۰")
          : symbol === "XAUUSD"
            ? prompt
            : prompt.replace("طلای", "بیت کوین").replace("۳ دلار", "۱۵۰ دلار").replace("۶ دلار", "۳۰۰ دلار"),
      );
    const action = async (kind, click) => {
      const response = page.waitForResponse(
        (r) =>
          r.url() === url + "/api/backtest/ai" &&
          r.request().method() === "POST" &&
          r.request().postDataJSON()?.action === kind,
      );
      await click();
      const res = await response;
      const json = await res.json();
      if (!res.ok()) throw Error(json.message);
      console.log(kind, json.job.status, json.job.id);
      return json.job.id;
    };
    await action("extract", () => desc.getByRole("button", { name: /Analyze strategy|تحلیل استراتژی/i }).click());
    await page.locator("#advanced-rules").waitFor();
    await desc.getByText("Available · Verified", { exact: true }).waitFor();
    const run = page.getByRole("button", { name: /Run backtest|اجرای بک.?تست/i, exact: true }).last();
    assert.ok(await run.isDisabled());
    await page
      .getByText(/I reviewed the rules|قوانین، بازه و هزینه/)
      .locator("input")
      .check();
    await action("run", () => run.click());
    const trade = page.getByRole("button", { name: "#1", exact: true });
    await trade.waitFor();
    console.log(
      "report",
      /Drawdown|افت سرمایه|افت حساب/i.test(await page.locator("body").innerText()),
      "svg",
      await page.locator("svg path").count(),
    );
    const curve = page.locator('select[aria-label="Curve"]');
    await curve.selectOption("drawdown");
    assert.equal(await curve.inputValue(), "drawdown");
    await curve.selectOption("value");
    await trade.click();
    await page.getByRole("button", { name: /Replay from entry|مرور از ورود/ }).click();
    await page.getByRole("button", { name: /Next bar|کندل بعدی/ }).click();
    assert.ok((await page.locator("canvas").count()) > 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(650);
    console.log({
      overflow: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      errors,
    });
    assert.equal(errors.length, 0);
  } finally {
    await browser.close();
  }
}
main();
