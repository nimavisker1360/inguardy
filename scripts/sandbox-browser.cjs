// Run only against a loopback preview with generated QA users and no live credentials.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const origin = "http://127.0.0.1:3186";
const admin = "/api/admin/payments/whop-sandbox",
  billing = "/api/account/whop-sandbox";
async function run(browser, fixtures) {
  const profiles = {};
  async function request(who, path, body, expected = 200) {
    const res = await profiles[who].request.fetch(origin + path, {
      method: body ? "POST" : "GET",
      headers: { origin },
      data: body,
      timeout: 150000,
      maxRedirects: 0,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status() !== expected)
      throw Error(
        path +
          " " +
          res.status() +
          " expected " +
          expected +
          " " +
          (data.error || data.code || ""),
      );
    return data;
  }
  for (const who of ["tester", "ordinary", "admin"]) {
    const { email, password } = fixtures[who];
    assert(email.endsWith("@example.test"));
    profiles[who] = await browser.newContext({
      viewport: { width: 1366, height: 900 },
    });
    await request(who, "/api/auth/sign-in/email", { email, password });
  }
  const userId = fixtures.tester.id;
  const manage = (body, status) =>
    request("admin", admin, { userId, ...body }, status);
  const simulate = (scenario, slug = "COACH_30D") =>
    manage({ action: "simulate", slug, scenario });
  const info = () => request("tester", "/api/billing?account=1");
  const reset = () => manage({ action: "reset", confirm: true });
  const toggle = (enabled) => manage({ action: "tester", enabled });
  await request(
    "ordinary",
    admin,
    { action: "tester", userId: fixtures.ordinary.id, enabled: true },
    403,
  );
  await request("ordinary", billing, null, 403);
  await toggle(true);
  await reset();
  await request("tester", "/api/billing/checkout", {}, 403);
  await request(
    "tester",
    billing,
    { action: "checkout", slug: "COACH_30D", price: 0 },
    400,
  );
  await manage({ action: "reset" }, 400);
  assert.equal((await info()).current, null);
  console.log("PASS login, admin, origin-scoped tester, live fence, tamper");
  const check = await request("tester", billing, { action: "test" });
  assert(check.ok);
  const normal = await profiles.ordinary.newPage();
  const page = await profiles.tester.newPage(),
    panel = await profiles.admin.newPage();
  async function view(page, path, text, width = 1366) {
    await page.setViewportSize({ width, height: 885 });
    await page.goto(origin + path, {
      waitUntil: "domcontentloaded",
      timeout: 160000,
    });
    if (text)
      await page
        .getByText(text, { exact: false })
        .first()
        .waitFor({ timeout: 50000 });
    if (path.startsWith("/premium?days=")) {
      await page.locator("[data-test-checkout]").first().waitFor({ timeout: 45000 });
    }
    await page.waitForTimeout(450);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    assert(overflow <= 2, path + " overflow " + overflow);
    if (process.env.SANDBOX_QA_SCREENSHOTS && page !== normal && !path.includes("?returned=")) {
      const dir = process.env.SANDBOX_QA_SCREENSHOTS;
      fs.mkdirSync(dir, { recursive: true });
      await page.screenshot({
        path: dir + "/" + path.split("?")[0].slice(1).replaceAll("/", "-") + "-" + width + ".png",
        animations: "disabled",
        maskColor: "#94a3b8",
        mask: [page.getByText(/@example\.test/i)],
      });
    }
    console.log("PASS", width, path.split("?")[0]);
  }
  const badge = "SANDBOX MODE — NO REAL MONEY";
  await view(normal, "/pricing", null, 390);
  assert(!(await normal.getByText(badge).count()));
  await view(panel, "/admin/users", "Disable Sandbox Tester", 1366);
  const testerRow = panel.getByRole("row").filter({ hasText: fixtures.tester.email });
  await testerRow.getByRole("button", { name: "Disable Sandbox Tester" }).click();
  await testerRow.getByRole("button", { name: "Enable Sandbox Tester" }).waitFor();
  await request("tester", billing, null, 403);
  await testerRow.getByRole("button", { name: "Enable Sandbox Tester" }).click();
  await testerRow.getByRole("button", { name: "Disable Sandbox Tester" }).waitFor();
  await testerRow.getByRole("link", { name: "Testing Center" }).click();
  await panel.waitForURL((u) => u.searchParams.get("tester") === userId);
  assert.equal((await request("admin", admin + "?tester=" + encodeURIComponent(userId))).selected, userId);
  console.log("PASS admin toggle and selected Testing Center link");
  await view(
    panel,
    "/admin/payments/whop-sandbox",
    "Sandbox Testing Center",
    390,
  );
  await view(panel, "/admin/payments/whop-sandbox", "Sandbox Testing Center");
  await view(page, "/assessment", badge, 390);
  await view(page, "/pricing", badge);
  await view(page, "/premium?days=30", badge, 390);
  const btn = page.locator('[data-test-checkout="COACH_30D"]');
  await btn.waitFor({ timeout: 45000 });
  await page
    .getByText("Applicable Taxes May Apply", { exact: true })
    .waitFor();
  await page.locator('[data-kind="coach"]').getByText("Due before tax", { exact: true }).waitFor();
  let intercepted = false;
  await page.route("https://sandbox.whop.com/**", async (route) => {
    intercepted = /^https:\/\/sandbox\.whop\.com\/checkout\/ch_/.test(
      route.request().url(),
    );
    await route.fulfill({ contentType: "text/html", body: "Test gateway" });
  });
  await btn.click();
  await page.waitForURL("https://sandbox.whop.com/**", { timeout: 45000 });
  assert(intercepted);
  const concurrent = await Promise.all([1, 2].map(() =>
    request("tester", billing, { action: "checkout", slug: "COACH_30D" }),
  ));
  assert(concurrent.every((item) => item.url.replace(/\/$/, "") === page.url().replace(/\/$/, "")));
  const receipts = (await request("tester", billing)).receipts;
  assert.equal(receipts.length, 1);
  console.log("PASS parallel checkout retries returned the original Whop Sandbox session");
  const launch = receipts[0].launch;
  assert.equal((await info()).current, null);
  await view(
    page,
    "/premium?returned=1&launch=" + launch,
    "Processing payment",
  );
  assert.equal((await info()).current, null);
  await request("tester", billing, { action: "cancel", launch });
  await view(page, "/premium?returned=1&launch=" + launch, "Cancelled");
  console.log("PASS real Sandbox session and return without payment");
  const wrongOrigin = await profiles.admin.request.post(origin + admin, {
    headers: { origin: "https://unrelated.example.test" },
    data: { action: "tester", userId, enabled: false },
  });
  assert.equal(wrongOrigin.status(), 403);
  await request("tester", billing);
  await simulate("Successful Payment");
  assert.equal((await info()).current.tier, "COACH");
  await view(page, "/dashboard/home", badge);
  await view(page, "/dashboard/tilt-check", badge, 390);
  await view(page, "/dashboard/risk-guardian", badge);
  await view(page, "/journal", badge);
  await view(page, "/dashboard/daily-journal", badge);
  await view(page, "/dashboard/academy", badge, 1366);
  await view(page, "/journal/playbooks", badge, 390);
  await view(page, "/journal/checklists", badge);
  await view(page, "/premium?days=30", "Unused credit");
  const ai = await request("tester", "/api/dashboard/ai-chat", {
    messages: [{ role: "user", content: "Review my journal" }],
    language: "en",
  });
  assert.match(ai.answer, /Sandbox/);
  const usage = await request("tester", "/api/ai/usage");
  assert(usage.simulated);
  assert(usage.usedToday === 1);
  const upgrade = await request("tester", billing, {
    action: "checkout",
    slug: "FULL_PATH_30D",
  });
  assert(upgrade.url.startsWith("https://sandbox.whop.com/checkout/ch_"));
  const pending = (await request("tester", billing)).receipts[0];
  assert.equal(pending.price, 100);
  await request("tester", billing, {
    action: "cancel",
    launch: pending.launch,
  });
  await simulate("Plan Upgrade");
  assert.equal((await info()).current.tier, "FULL_PATH");
  await view(page, "/dashboard/academy", badge, 390);
  await simulate("Early Renewal", "FULL_PATH_30D");
  await manage({ action: "clock", days: 1 });
  await manage({ action: "clock", days: 7 });
  await manage({ action: "clock", days: 30 });
  await manage({ action: "clock", days: "reset" });
  await manage({ action: "clock", days: 7 });
  assert.equal((await request("tester", "/api/ai/usage")).usedToday, 0);
  await manage({ action: "clock", days: "expire" });
  assert.equal((await info()).current, null);
  await request(
    "tester",
    "/api/dashboard/ai-chat",
    { messages: [{ role: "user", content: "Test" }] },
    403,
  );
  await reset();
  assert.equal((await request("tester", billing)).receipts.length, 0);
  await toggle(false);
  await request("tester", billing, null, 403);
  console.log(
    "PASS Coach, mock AI, upgrade, Full Path, renewal, clock, expiry, reset, disable",
  );
}
(async () => {
  const fixtures = JSON.parse(fs.readFileSync(0, "utf8"));
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    await run(browser, fixtures);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 320));
  process.exitCode = 1;
});
