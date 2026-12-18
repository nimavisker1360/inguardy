// Only fictional QA identities supplied on stdin. Runs on a loopback preview.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict"),
  fs = require("node:fs");
const base = "http://127.0.0.1:3186",
  path = "/api/admin/payments/whop-sandbox";
const fixtures = JSON.parse(fs.readFileSync(0, "utf8"));
const dir = process.env.SANDBOX_QA_SCREENSHOTS;

async function run(browser) {
  const profiles = {};
  async function api(user, url, body, status = 200) {
    const res = await profiles[user].request.fetch(base + url, {
      method: body ? "POST" : "GET",
      headers: { origin: base },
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
    await profiles[who].addCookies(
      local.map((cookie) => ({ ...cookie, domain: "localhost" })),
    );
  }
  const userId = fixtures.tester.id;
  const cmd = (body, status) => api("admin", path, { userId, ...body }, status);
  const center = async () =>
    (await api("admin", path + "?tester=" + encodeURIComponent(userId))).center;
  const billing = () => api("tester", "/api/billing?account=1");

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
  const hosted = process.argv.includes("--hosted");
  const read = "/api/admin/payments/readiness";
  if (!hosted) {
    await api("ordinary", read, {}, 403);
    const outside = await profiles.ordinary.newPage();
    await visit(outside, "/premium?days=30", 390);
    await outside
      .getByText("Due before tax", { exact: true })
      .first()
      .waitFor();
    assert.equal(await outside.locator("[data-test-checkout]").count(), 0);
    assert(
      !/SANDBOX MODE|Simulated purchase|Apple Pay|Google Pay|Crypto|TRC20/i.test(
        await outside.locator("body").innerText(),
      ),
    );
    await capture(outside, "ordinary-checkout-390");
    const hydrated=panel.waitForResponse(r=>new URL(r.url()).pathname==="/api/admin/billing",{timeout:65000})
    await visit(panel, "/admin/payments", 1366);
    const billingRes=await hydrated
    assert(billingRes.ok(),"admin billing "+billingRes.status())
    console.log("PASS admin billing response")
    if(process.env.WHOP_AUDIT_QA==="1"){
      const deliveries=(await billingRes.json()).events.filter(e=>e.kind==="membership.cancel_at_period_end_changed")
      assert(deliveries.some(e=>e.cancelAtPeriodEnd===true)&&deliveries.some(e=>e.cancelAtPeriodEnd===false))
      assert(deliveries.every(e=>!("detail" in e)&&e.processedAt&&!e.attemptId))
      const toggle=panel.getByText(/Recent webhook deliveries/).first()
      await toggle.click()
      for(const value of ["Yes","No"])await panel.getByText("Audit only · cancel at period end "+value).first().waitFor({timeout:15000})
      await toggle.click()
      console.log("PASS admin audit yes and no, no raw event data")
    }
    await panel
      .getByText(/Production Readiness/)
      .first()
      .click();

    await api("ordinary", "/api/billing/production-test", {action:"preview"}, 404);
    await api("tester", "/api/billing/production-test", {action:"preview",userId:"forged"}, 400);
    await api("admin", "/api/billing/production-test", {action:"checkout"}, 400);
    console.log("PASS preflight access denied, spoofed account and direct checkout rejected")
    const wait = panel.waitForResponse((res) => new URL(res.url()).pathname===read,{timeout:65000});
    await button(panel, "Run readiness check").click();
    const res = await wait;
    assert(res.ok(), "readiness HTTP " + res.status());
    const report = await res.json();
    assert.equal(report.ready, false);
    assert.equal(report.checks.length, 16);
    assert.deepEqual(report.sources,["Automatically Verified","Manually Verified","Sandbox Verified","Production Verified","Not Tested"])
    for(const c of report.checks){
      assert(report.sources.includes(c.source))
      if(c.status==="PASS")assert.notEqual(c.source,"Not Tested")
    }
    for (const source of report.sources) await panel.getByText(source+" · ", {exact:false}).first().waitFor({timeout:12000});
    assert.equal(report.checks[8].status,"BLOCKED")
    console.log("PASS 5 evidence labels and 16 results in admin panel; public upgrade still blocked")
    assert(report.checks[15].note.includes("25/25"));
    assert(
      !/api_key|whsec_|secret[=:]|bearer |biz_|plan_[a-z0-9]{9}/i.test(
        JSON.stringify(report),
      ),
    );
    await panel.getByText("Latest Automated Test Results").waitFor();
    await capture(panel, "admin-readiness-1366");
    console.log(
      "PASS admin-only 16 readiness checks, no secrets, ordinary checkout",
    );
  }
  const before = await center(),
    r = before.payments.find(
      (p) => p.source === "Whop Sandbox" && p.status === "paid",
    );
  assert(
    r &&
      r.details.total === 178.8 &&
      r.details.tax === 29.8 &&
      r.details.subtotal === 149,
    "verified tax fixture",
  );
  assert(r.details.simulated - r.details.actual > 156 * 86400000);
  const history = (await billing()).receipts.find((x) => x.id === r.launch);
  assert.equal(history.amount, 178.8);
  assert.equal(history.currency, "USD");
  assert.deepEqual(history.details, r.details);
  assert.equal(+new Date(history.date), r.details.actual);
  const time = await profiles.tester.request.put(base + "/api/account/time", {
    headers: { origin: base },
    data: {
      mode: "manual",
      zone: "Europe/Istanbul",
      dateFormat: "YYYY-MM-DD",
      hourCycle: "24",
      seconds: false,
    },
  });
  assert(time.ok());
  const date = (n) =>
    new Date(n + 3 * 3600000).toISOString().slice(0, 16).replace("T", " · ");
  await page.addInitScript(() =>
    localStorage.setItem(
      "tradivix-dashboard-theme",
      innerWidth < 768 ? "dark" : "light",
    ),
  );
  if (!hosted) {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const mask = "**/api/account/time";
    await page.route(mask, async (request) => {
      await gate;
      await request.continue();
    });
    try {
      await visit(page, "/premium?returned=1&launch=" + r.launch, 390);
      const section = page.getByTestId("receipt-breakdown").first();
      await section.waitFor();
      assert.equal(await section.locator("time").count(), 0);
      assert(!(await section.innerText()).includes("UTC"));
      console.log("PASS no UTC placeholder while account time is pending");
    } finally {
      release();
      await page.unroute(mask);
    }
  }
  for (const width of [390, 1366]) {
    for (const [name, url] of [
      ["receipt", "/premium?returned=1&launch=" + r.launch],
      ["billing", "/premium?days=30"],
    ]) {
      await visit(page, url, width);
      const details = page.getByTestId("receipt-breakdown").first();
      await details.waitFor({ timeout: 45000 });
      if ((await details.getAttribute("open")) === null)
        await details.locator("summary").click();
      await details
        .getByText(date(r.details.actual), { exact: true })
        .first()
        .waitFor();
      assert.equal(
        await page
          .locator("html")
          .evaluate((root) => root.classList.contains("dark")),
        width === 390,
      );
      const summary = await details.innerText();
      for (const part of [
        "$149.00",
        "$29.80",
        "$178.80",
        "USD",
        date(r.details.simulated),
        date(r.details.start),
        date(r.details.end),
        date(r.details.received),
      ])
        assert(summary.includes(part), name + " missing " + part);
      if (r.details.local) assert(summary.includes(r.details.local.currency));
      if (name === "receipt") {
        assert.equal(
          await page.getByTestId("receipt-days").innerText(),
          before.summary.remainingDays + " days",
        );
        assert.equal(
          await page.getByTestId("receipt-access").innerText(),
          "Active",
        );
        assert(
          (await page.getByTestId("payment-welcome").innerText()).includes(
            "Payment Successful",
          ),
        );
      }
      await details.scrollIntoViewIfNeeded();
      if (!hosted) await capture(page, "ready-" + name + "-" + width);
      console.log(
        "PASS",
        name,
        width,
        "tax, currency, actual/virtual and access timestamps",
      );
    }
  }
  const payload = {
    action: "simulate",
    payment: r.payment,
    slug: "FULL_PATH_30D",
  };
  const refused = await cmd({ ...payload, scenario: "Duplicate Refund" }, 400);
  assert.equal(
    refused.error,
    "This payment must be refunded before a duplicate refund can be simulated.",
  );
  await visit(
    panel,
    "/admin/payments/whop-sandbox?tester=" + encodeURIComponent(userId),
    390,
  );
  const selector = panel.getByLabel(/Select Payment for Refund/);
  await selector.selectOption(r.payment);
  const action = panel.getByLabel(/Internal simulation/i);
  const duplicate = action.locator('option[value="Duplicate Refund"]');
  assert(await duplicate.isDisabled());
  assert.equal(await duplicate.getAttribute("title"), refused.error);
  await action.selectOption("Full Refund → Duplicate Refund");
  const estimate = panel.getByTestId("estimate");
  await estimate.getByText(/Full Refund → Duplicate Refund/).waitFor();
  assert((await estimate.innerText()).includes("$178.80"));
  await button(panel, "Preview only").click();
  await panel
    .getByText(/Duplicate refund ignored. No additional changes were made./)
    .first()
    .waitFor();
  const result = panel.getByTestId("comparison");
  assert((await result.innerText()).includes("refunded"));
  await result.scrollIntoViewIfNeeded();
  if (!hosted) await capture(panel, "ready-duplicate-390");
  for (const scenario of [
    "Partial Refund",
    "Payment Dispute → Dispute Won",
    "Payment Dispute → Dispute Lost",
  ]) {
    const v = await cmd({ ...payload, scenario });
    assert(v.comparison.preview);
    if (scenario === "Partial Refund")
      assert.equal(v.comparison.after.refunded, 8940);
  }
  const after = await center();
  for (const key of ["payments", "duplicates", "audit", "events", "terms"])
    assert.deepEqual(after[key], before[key], key + " changed");
  assert.equal(after.summary.end, before.summary.end);
  console.log(
    "PASS selected refund rejected, disabled tooltip, chained rollback, partial and disputes, unchanged history",
  );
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
      .filter((l) => l.includes("whop-ready-browser.cjs"))
      .slice(-3),
  );
  process.exitCode = 1;
});
