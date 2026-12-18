// Only fictional QA identities supplied on stdin. Runs on a loopback preview.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict"),
  fs = require("node:fs");
const base = "http://127.0.0.1:3186",
  path = "/api/admin/payments/whop-sandbox";
const fixtures = JSON.parse(fs.readFileSync(0, "utf8"));
const dir = process.env.SANDBOX_QA_SCREENSHOTS;
const badge = "SANDBOX MODE — NO REAL MONEY";
async function run(browser) {
  const profiles = {};
  async function api(user, url, body, status = 200, key) {
    const res = await profiles[user].request.fetch(base + url, {
      method: body ? "POST" : "GET",
      headers: { origin: base, ...(key && { "Idempotency-Key": key }) },
      data: body,
      maxRedirects: 0,
      timeout: 65000,
    });
    assert.equal(
      res.status(),
      status,
      url.split("?")[0] + " got " + res.status() + " expected " + status,
    );
    return res.json();
  }
  for (const who of ["admin", "tester", "ordinary"]) {
    const { email, password } = fixtures[who];
    assert(email.endsWith("@example.test"));
    profiles[who] = await browser.newContext({
      viewport: { width: 1366, height: 900 },
    });
    await api(who, "/api/auth/sign-in/email", { email, password });
    // QA-only. Next normalizes some local middleware redirects to localhost.
    const local = await profiles[who].cookies(base);
    assert(local.length);
    await profiles[who].addCookies(local.map(cookie => ({...cookie,domain:"localhost"})));
  }
  const userId = fixtures.tester.id;
  const cmd = (body, status) => api("admin", path, { userId, ...body }, status);
  const toggle = (enabled) => cmd({ action: "tester", enabled });
  const reset = () => cmd({ action: "reset", confirm: true });
  const at = (days) => cmd({ action: "clock", days });
  const simulate = (scenario, slug = "COACH_30D", payment) =>
    cmd({ action: "simulate", scenario, slug, payment });
  const center = async () =>
    (await api("admin", path + "?tester=" + encodeURIComponent(userId))).center;
  const billing = () => api("tester", "/api/billing?account=1");
  const usage = () => api("tester", "/api/ai/usage");
  const panel = await profiles.admin.newPage(),
    page = await profiles.tester.newPage();
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const visit = async (p, url, width = 1366) => {
    await p.setViewportSize({ width, height: 900 });
    await p.goto(base + url, { waitUntil: "domcontentloaded", timeout: 90000 });
  };
  async function capture(p, name) {
    await p.waitForTimeout(350);
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 2,
      ),
      name + " horizontally clips",
    );
    if (dir) {
      fs.mkdirSync(dir, { recursive: true });
      await p.screenshot({
        path: dir + "/" + name + ".png",
        animations: "disabled",
        maskColor: "#9ca3af",
        mask: [p.getByText(/@example\.test/i)],
      });
    }
  }
  async function access(label, tier, days = 0) {
    const [b, c, u] = await Promise.all([billing(), center(), usage()]);
    assert.equal(b.current?.tier ?? null, tier);
    assert.equal(c.summary.remainingDays, days);
    assert.equal(b.access.remainingDays, days);
    assert.equal(u.access.end, c.summary.end);
    assert(u.simulated);
    if (tier) assert.equal(+new Date(b.current.end), c.summary.end);
    await visit(page, "/dashboard/home");
    if (tier) {
      await page.waitForURL((u) => u.pathname === "/dashboard/home");
      await page.getByText(badge).first().waitFor();
      await page
        .getByText(new RegExp(days + " days? of access remaining"))
        .first()
        .waitFor({ timeout: 15000 });
    } else {
      await page.waitForURL((u) => u.pathname === "/premium",{timeout:8000});
      assert.equal(await page.locator('[data-testid="payment-welcome"]').count(),0);
    }
    const key = crypto.randomUUID();
    const chat = (status) => api("tester", "/api/dashboard/ai-chat", {
      messages: [{ role: "user", content: "Review journal" }],
      language: "en",
    }, status, key);
    const result = await chat(tier ? 200 : 403);
    if (tier) {
      assert.match(result.answer, /Sandbox/);
      assert.equal((await usage()).usedToday, u.usedToday + 1);
      assert.equal((await chat(409)).code, "duplicate");
      assert.equal((await usage()).usedToday, u.usedToday + 1);
    }
    console.log(
      "PASS UI and backend",
      label,
      days,
      "days · AI",
      u.limit,
      u.isUnlimited ? "unlimited" : "limited",
    );
  }
  async function receipt(row, status, days, width = 1366) {
    await visit(page, "/premium?returned=1&launch=" + row.launch, width);
    await page
      .locator('[data-testid="receipt-access"]')
      .waitFor({ timeout: 30000 });
    assert.equal(
      await page.locator('[data-testid="receipt-access"]').innerText(),
      status,
    );
    assert.equal(
      await page.locator('[data-testid="receipt-days"]').innerText(),
      days + " days",
    );
    const box = page.locator('[data-testid="payment-welcome"]');
    assert.equal(await box.count(), 1);
    assert((await box.innerText()).includes(row.payment));
    await box.scrollIntoViewIfNeeded();
    await capture(page, "receipt-" + status + "-" + width);
  }
  await toggle(true);
  try {
    await reset();
    await access("Free", null);
    await visit(
      panel,
      "/admin/payments/whop-sandbox?tester=" + encodeURIComponent(userId),
      390,
    );
    await button(panel, "Run Selected Test").waitFor();
    await panel
      .getByLabel("Automated test", { exact: true })
      .selectOption({ label: "Credit reset chain" });
    await button(panel, "Run Selected Test").click();
    await panel.getByText("1 / 1 passed", { exact: true }).waitFor();
    await button(panel, "Run All Tests").click();
    await panel
      .getByText("25 / 25 passed", { exact: true })
      .waitFor({ timeout: 35000 });
    await panel
      .getByText("View Test Details", { exact: false })
      .first()
      .click();
    await panel
      .getByText("25 / 25 passed", { exact: true })
      .scrollIntoViewIfNeeded();
    await capture(panel, "automation-390");
    const download = panel.waitForEvent("download");
    await button(panel, "Export Test Report").click();
    const file = await download;
    const reports = JSON.parse(fs.readFileSync(await file.path(), "utf8"));
    assert.equal(reports.length, 25);
    assert(
      reports.every(
        (x) =>
          x.status === "PASS" && x.before && x.after && x.expected && x.actual,
      ),
    );
    if (dir)
      fs.writeFileSync(dir + "/report.json", JSON.stringify(reports, null, 2));
    assert.equal((await center()).payments.length, 0);
    console.log(
      "PASS isolated run all, selected, details, JSON export, state unchanged",
    );
    await simulate("Successful Payment");
    await access("Coach", "COACH", 30);
    const first = (await center()).payments[0];
    await at(7);
    assert.equal((await usage()).usedToday, 0);
    await receipt(first, "Active", 23, 390);
    await simulate("Early Renewal");
    await simulate("Early Renewal");
    await simulate("Plan Upgrade");
    await access("Upgraded", "FULL_PATH", 30);
    const upgrade = (await center()).payments[0];
    assert.equal(upgrade.credit, 13557);
    assert.equal(upgrade.paid, 1343);
    await receipt(first, "Revoked", 30);
    await visit(
      panel,
      "/admin/payments/whop-sandbox?tester=" + encodeURIComponent(userId),
    );
    const select = panel.getByLabel(/Select Payment for Refund/);
    await select.selectOption(upgrade.payment);
    const replay = button(panel, "Replay Existing Webhook ×10");
    await replay.click();
    await panel
      .getByText(/10 duplicate events ignored/)
      .first()
      .waitFor();
    const replayed = await center();
    assert.equal(replayed.duplicates[0].attempts, 10);
    assert.equal(replayed.payments.length, 4);
    assert.equal(replayed.summary.end, upgrade.expires);
    await capture(panel, "replay-1366");
    await at("reset");
    assert(!(await billing()).plans.some((p) => p.credit > 0));
    console.log(
      "PASS three Coach terms, +7 days, $135.57 credit, $13.43 paid, replay and clock reset",
    );
    await reset();
    await at(30);
    await at(30);
    await at(7);
    await simulate("Successful Payment", "FULL_PATH_30D");
    const current = (await center()).payments[0];
    await receipt(current, "Active", 30, 390);
    await simulate("Early Renewal", "FULL_PATH_30D");
    const next = (await center()).payments[0];
    assert.equal(current.expires, next.started);
    await page.getByTestId("receipt-days").filter({hasText: /^60 days$/})
      .waitFor({ timeout: 28000 });
    console.log("PASS open-tab invalidation via sandbox revision");
    await access("Full Path", "FULL_PATH", 60);
    await receipt(next, "Scheduled", 60);
    await receipt(current, "Active", 60, 390);
    await visit(page, "/premium?days=30", 390);
    const summary = page.locator('section[aria-labelledby="active-plan"]');
    const remaining = summary.getByText("Remaining Days", { exact: true }).locator("xpath=following-sibling::strong");
    await remaining.waitFor();
    assert.equal(await remaining.innerText(), "60");
    await summary.getByText("Expiration Date", { exact: true }).waitFor();
    assert.equal((await billing()).access.remainingDays, 60);
    await capture(page, "billing-60-390");
    const other = await profiles.ordinary.newPage();
    await visit(other, "/premium?returned=1&launch=" + current.launch);
    await other
      .getByText(/Receipt unavailable/)
      .first()
      .waitFor();
    assert(
      !(await other.locator("body").innerText()).includes(current.payment),
    );
    await cmd(
      { action: "simulate", scenario: "Full Refund", slug: "FULL_PATH_30D" },
      400,
    );
    await cmd(
      {
        action: "simulate",
        scenario: "Full Refund",
        slug: "FULL_PATH_30D",
        payment: first.payment,
      },
      400,
    );
    await visit(
      panel,
      "/admin/payments/whop-sandbox?tester=" + encodeURIComponent(userId),
      390,
    );
    await select.selectOption(next.payment);
    await panel
      .getByLabel(/Internal simulation/i)
      .selectOption({ label: "Full Refund" });
    await button(panel, "Run simulation").click();
    await panel
      .getByText(/Internal · Full Refund/)
      .first()
      .waitFor();
    const refund = await center();
    assert.equal(refund.summary.end, current.expires);
    assert.equal(
      refund.payments.find((x) => x.payment === next.payment).refundable,
      0,
    );
    await capture(panel, "selected-refund-390");
    await simulate("Full Refund", "FULL_PATH_30D", current.payment);
    await access("Refunded", null);
    await receipt(current, "Revoked", 0, 390);
    console.log(
      "PASS targeted refund, unrelated term preserved and unauthorized access blocked",
    );
    await reset();
    await simulate("Successful Payment");
    const expired = (await center()).payments[0];
    await at("expire");
    await access("Expired", null);
    await receipt(expired, "Expired", 0);
    console.log("PASS all access states");
  } finally {
    await reset();
    await toggle(false);
  }
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    await run(browser);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(
    e.message.slice(0, 300),
    e.stack
      .split("\n")
      .filter((l) => l.includes("sandbox-ledger-browser.cjs"))
      .slice(-3),
  );
  process.exitCode = 1;
});
