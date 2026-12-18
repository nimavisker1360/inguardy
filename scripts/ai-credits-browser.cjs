const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict"),
  { createHmac } = require("node:crypto"),
  { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
const base = process.env.BETTER_AUTH_URL;
assert.equal(base, "http://127.0.0.1:4319");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/credits_test");
assert.equal(new URL(process.env.DATABASE_URL).hostname, "127.0.0.1");
assert.equal(new URL(process.env.DATABASE_URL).port, "56439");
let browser, page;
async function ctx(name, zone = "Europe/Istanbul") {
  const u = await db.user.findFirstOrThrow({
    where: { name, email: { endsWith: "@example.invalid" } },
    include: { sessions: true },
    orderBy: { createdAt: "desc" },
  });
  const token = u.sessions[0].token;
  const value = encodeURIComponent(
    token + "." + createHmac("sha256", process.env.BETTER_AUTH_SECRET).update(token).digest("base64"),
  );
  const context = await browser.newContext({
    baseURL: base,
    timezoneId: zone,
    viewport: { width: 1366, height: 900 },
  });
  await context.addCookies([
    { name: "better-auth.session_token", value, url: base },
    { name: "__Secure-better-auth.session_token", value, domain: "127.0.0.1", path: "/", secure: true },
  ]);
  return { context, u };
}
async function widths(page) {
  for (const width of [360, 390, 430, 768, 1366, 1920]) {
    await page.setViewportSize({ width, height: 880 });
    await page.waitForTimeout(100);
    const diff = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(diff <= 1, "overflow " + diff + " width " + width + " at " + page.url());
  }
}
async function main() {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  if (process.argv[2] === "devices") return testDevices();
  if (process.argv[2] === "policy") return testPolicy();
  const { context: c, u } = await ctx("member");
  await c.request.put("/api/account/time", {
    data: { mode: "manual", zone: "Asia/Kolkata", seconds: true, hourCycle: "12", dateFormat: "DD/MM/YYYY" },
  });
  const run = await db.checklistRun.findFirstOrThrow({ where: { userId: u.id } });
  const get = (path) => c.request.get("/api/" + path);
  const api = "ai/usage",
    admin = "admin/ai-usage",
    time = "account/time";
  const priv = await get(admin);
  assert.equal(priv.status(), 403);
  const usage = await get(api);
  assert.equal(usage.status(), 200);
  const credits = await usage.json();
  assert(!/token|cost|usd|usage/i.test(JSON.stringify(credits)));
  assert.equal(credits.limit, 3);
  assert.equal(
    (
      await c.request.put("/api/" + time, {
        data: { mode: "manual", zone: "+03:00", seconds: false, hourCycle: "24", dateFormat: "YYYY-MM-DD" },
      })
    ).status(),
    400,
  );
  console.log("PASS restricted admin, sanitized credits, invalid time");
  page = await c.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 180)));
  const btn = (text) => page.getByRole("button", { name: text, exact: true });
  const wait = (text) => page.getByText(text, { exact: false }).first().waitFor({ state: "visible" });
  page.on("dialog", (d) => d.accept());
  const goto = async (path) => {
    await page.goto(base + path, { waitUntil: "domcontentloaded" });
  };
  await goto("/dashboard/settings");
  await wait("Date & Time Preferences");
  await wait("UTC+05:30");
  const section = page.locator("section").filter({ hasText: "Date & Time Preferences" }).last();
  await section.locator("select").first().selectOption("auto");
  await section.locator("select").nth(1).selectOption("24");
  await section.locator("input[type=checkbox]").uncheck();
  await btn("Save preferences").click();
  await page.getByText("Saved", { exact: true }).first().waitFor();
  await widths(page);
  const saved = await (await get(time)).json();
  assert.equal(saved.mode, "auto");
  assert.equal((await (await get(api)).json()).resetAt, credits.resetAt);
  console.log("PASS preferences, 6 widths, UTC reset unchanged");
  await goto("/journal/playbooks/ai");
  await page.locator("[data-ai-credits]").filter({ hasText: "23:30" }).first().waitFor();
  await widths(page);
  const area = page.locator("textarea").first();
  await area.fill("استراتژی آزمایشی فارسی");
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll("button")).some(
      (b) => b.textContent.includes("Analyze strategy") && !b.disabled,
    ),
  );
  console.log("PASS AI studio local reset and 6 sizes");
  await goto("/journal/checklists/run?id=" + run.id);
  await wait("Complete your checklist");
  await page.waitForLoadState("networkidle");
  assert(!(await page.locator(".warning").count()));
  await page.getByRole("group", { name: "Confirm setup" }).getByText("Yes", { exact: true }).click();
  await wait("completed 1 of 3");
  await page.getByRole("group", { name: "Risk approved" }).getByText("No", { exact: true }).click();
  await wait("A critical condition");
  assert((await page.locator(".warning").innerText()).includes("Risk approved"));
  await page.getByRole("button", { name: /Review Failed Rules/ }).click();
  assert.equal(await page.getByRole("group", { name: "Confirm setup" }).count(), 0);
  await widths(page);
  console.log("PASS not started / partial / critical / filter and 6 widths");
  await goto("/journal/playbooks/new");
  await page.waitForLoadState("networkidle");
  await page
    .locator("fieldset input:not([type=checkbox])")
    .first()
    .fill("Session " + Date.now());
  const steps = page.locator("button.step");
  await steps.nth(2).click();
  for (const stage of ["BEFORE", "DURING", "AFTER"]) {
    await page
      .locator("label")
      .filter({ hasText: "Test " + stage })
      .locator("input")
      .click();
    await page.getByRole("combobox", { name: "Test " + stage, exact: true }).selectOption(stage);
  }
  await steps.nth(3).click();
  await wait("Edit risk & checklists");
  for (const s of ["Before Trade", "During Trade", "After Trade", "1 Critical"]) await wait(s);
  await widths(page);
  await btn("Preview").first().click();
  await page
    .getByRole("dialog")
    .getByText(/Confirm setup/)
    .waitFor();
  await page.keyboard.press("Escape");
  await btn("Edit risk & checklists").click();
  assert.equal(await page.getByRole("combobox", { name: "Test AFTER", exact: true }).inputValue(), "AFTER");
  console.log("PASS stages preview and edit six widths");

  const commit = page.waitForResponse(
    (r) => r.url().endsWith("/api/journal/playbooks") && r.request().method() === "POST",
  );
  await btn("Save as Draft").click();
  const response = await commit;
  assert.equal(response.ok(), true, "playbook save " + response.status());
  const savedBook = (await response.json()).playbook;
  await page.getByText(savedBook.name, { exact: true }).first().waitFor();
  console.log("PASS saved detail renders");
  await page.evaluate(() => localStorage.setItem("tradivix-dashboard-theme", "dark"));
  await c.addCookies([{ url: base, name: "tradivix_dashboard_theme", value: "dark" }]);
  await goto("/journal/playbooks/" + savedBook.id + "/edit");
  await page.locator("fieldset input:not([type=checkbox])").first().waitFor();
  assert.equal(
    await page.locator("fieldset input:not([type=checkbox])").first().inputValue(),
    savedBook.name,
  );
  await steps.nth(3).click();
  await wait("After Trade");
  await widths(page);
  assert.equal(await page.evaluate(() => !!document.querySelector(".dark")), true);
  assert.deepEqual(errors, []);
  console.log("PASS actual edit form reloaded in dark mode");
  const editions = await db.playbookEdition.findMany({
    where: { strategyId: savedBook.id },
    orderBy: { version: "asc" },
  });
  assert.deepEqual(
    editions[0].snapshot.checklistLinks.map((l) => l.stage),
    ["BEFORE", "DURING", "AFTER"],
  );
  const reload = await get("journal/playbooks/" + savedBook.id);
  assert.deepEqual(
    (await reload.json()).playbook.checklists.map((l) => l.stage),
    ["BEFORE", "DURING", "AFTER"],
  );
  const payload = response.request().postDataJSON();
  const patch = await c.request.patch("/api/journal/playbooks/" + savedBook.id, {
    data: {
      ...payload,
      updatedAt: savedBook.updatedAt,
      name: savedBook.name + " updated",
      linkOptions: Object.fromEntries(
        payload.checklistTemplateIds.map((id, i) => [id, { stage: "BEFORE", isDefault: i === 0 }]),
      ),
    },
  });
  assert(patch.ok(), "revision " + patch.status());
  const all = await db.playbookEdition.findMany({
    where: { strategyId: savedBook.id },
    orderBy: { version: "asc" },
  });
  assert.equal(all.length, 2);
  assert.deepEqual(all[0], editions[0]);
  assert.deepEqual(
    all[1].snapshot.checklistLinks.map((l) => l.stage),
    ["BEFORE", "BEFORE", "BEFORE"],
  );
  console.log("PASS persisted links, re-open, version increment and immutable snapshots");
  const { context: z } = await ctx("concurrent");
  assert.equal((await z.request.get("/api/journal/playbooks/" + savedBook.id)).status(), 404);
  const manual = await z.newPage();
  await manual.goto(base + "/journal/playbooks/ai", { waitUntil: "domcontentloaded" });
  await manual.waitForLoadState("networkidle");
  const input = manual.locator("textarea").first();
  await input.fill("بازگشت به شرایط ورود");
  await manual.getByRole("button", { name: "Continue Manually" }).click();
  assert.equal(await manual.locator("fieldset textarea").first().inputValue(), "بازگشت به شرایط ورود");
  console.log("PASS nonempty manual handoff and cross-account isolation");
  const { context: adminContext } = await ctx("admin");
  const adminPage = await adminContext.newPage();
  await adminPage.goto(base + "/admin/ai-usage", { waitUntil: "domcontentloaded" });
  await adminPage.getByText("AI Usage Management", { exact: true }).waitFor();
  await adminPage.getByText("Reset schedule & audit log", { exact: true }).click();
  await adminPage.getByLabel("Reset policy").selectOption("monthly");
  await adminPage.getByText("Preview change", { exact: true }).click();
  await adminPage.getByText("Confirm policy change", { exact: true }).waitFor();
  assert.equal((await db.aiQuotaPolicy.findFirst({ orderBy: { revision: "desc" } })).mode, "fixed");
  console.log("PASS admin dashboard preview without changing policy");
}
async function testDevices() {
  const { context: a } = await ctx("member", "Australia/Sydney");
  const { context: b } = await ctx("member", "Europe/Istanbul");
  const { context: c } = await ctx("concurrent", "Europe/London");
  const path = "/api/account/time";
  const previous = await (await a.request.get(path)).json();
  if(previous.mode !== "auto") assert.equal((await a.request.put(path,{data:{...previous,mode:"auto",zone:null}})).status(),200);
  assert.equal((await (await a.request.get(path)).json()).mode,"auto");
  const before = await (await c.request.get(path)).json();
  const manual = {
    mode: "manual",
    zone: "Asia/Kolkata",
    hourCycle: "24",
    dateFormat: "YYYY-MM-DD",
    seconds: false,
  };
  try {
    assert.equal((await a.request.put(path, { data: manual })).status(), 200);
    assert.deepEqual(await (await b.request.get(path)).json(), manual);
    assert.deepEqual(await (await c.request.get(path)).json(), before);
    page = await b.newPage();
    const ui = page.locator("[data-ai-credits]").first();
    await page.goto(base + "/journal/playbooks/ai", { waitUntil: "domcontentloaded" });
    await ui.filter({ hasText: "Asia/Kolkata" }).waitFor();
    assert((await ui.innerText()).includes("02:00"));
    await a.request.put(path, { data: previous });
    await page.reload({ waitUntil: "domcontentloaded" });
    await ui.filter({ hasText: "Europe/Istanbul" }).waitFor();
    assert((await ui.innerText()).includes("23:30"));
    const second = await a.newPage();
    await second.goto(base + "/journal/playbooks/ai", { waitUntil: "domcontentloaded" });
    await second.locator("[data-ai-credits]").filter({ hasText: "Australia/Sydney" }).waitFor();
    assert.equal(
      (await (await b.request.get("/api/ai/usage")).json()).resetAt,
      (await (await a.request.get("/api/ai/usage")).json()).resetAt,
    );
    console.log(
      "PASS independent browser contexts, manual sync after reload, account isolation, automatic device zone",
    );
  } finally {
    await a.request.put(path, { data: previous });
  }
}
async function testPolicy() {
  const { context: a } = await ctx("admin");
  const { context: c, u } = await ctx("concurrent");
  const endpoint = "/api/admin/ai-usage";
  const get = async () => {
    const res = await a.request.get(endpoint);
    assert.equal(res.status(), 200);
    return res.json();
  };
  const post = async (data) => a.request.post(endpoint, { data, headers: { origin:base } });
  const initial = await get();
  assert(
    initial.feature.some(
      (v) => v.label === "AI Coach" && v.success >= 2 && v.failed >= 1 && Number(v.tokens) >= 120,
    ),
  );
  assert(initial.users.find((v) => v.id === u.id));
  const usage = async () => (await c.request.get("/api/ai/usage")).json();
  async function change(mode, zone) {
    const old = await get();
    const data = { mode, zone, revision: old.current.revision };
    const preview = await post(data);
    assert.equal(preview.status(), 200);
    const { approval } = await preview.json();
    assert.equal((await get()).current.revision, data.revision);
    assert.equal((await post({ ...data, approval: approval + "1" })).status(), 409);
    assert.equal((await post({ ...data, approval })).status(), 200);
    assert.equal((await post({ ...data, approval })).status(), 409);
    assert.equal((await get()).audit[0].mode, mode);
  }
  try {
    await change("monthly", "America/New_York");
    assert((await usage()).limit >= 84);
    await change("rolling", "Asia/Tehran");
    assert.equal((await usage()).remaining, 0);
    console.log("PASS usage rollups, preview, tamper and replay rejection, monthly, rolling, audit");
    page = await c.newPage();
    const other = await c.newPage();
    const path = base + "/journal/playbooks/ai";
    const counts = [0, 0];
    for (const [i, p] of [page, other].entries()) {
      p.setDefaultTimeout(15000);
      p.on("request", (r) => {
        if (r.url().endsWith("/api/ai/usage")) counts[i]++;
      });
      await p.goto(path, { waitUntil: "domcontentloaded" });
      await p.locator("[data-ai-credits]").filter({ hasText: "0 / 3" }).waitFor();
      await p.locator("textarea").first().fill("استراتژی تست");
      assert(await p.getByRole("button", { name: "Analyze strategy" }).isDisabled());
    }
    const now = Date.now();
    await db.aiUsageEvent.updateMany({
      where: { userId: u.id },
      data: { createdAt: new Date(now - 86400000 + 10000) },
    });
    await page.evaluate(() => {
      window.testChannel = new BroadcastChannel("inguardy-credits");
      window.testChannel.postMessage("refresh");
    });
    await page.waitForTimeout(1500);
    const before = counts.slice();
    await page.evaluate(() => {
      const t = Date.now;
      Date.now = () => t() + 48 * 3600000;
    });
    await page.waitForTimeout(1800);
    assert(await page.getByRole("button", { name: "Analyze strategy" }).isDisabled());
    assert(counts[0] > before[0]);
    await c.setOffline(true);
    await page.locator("body").getByText("Checking AI credits…").first().waitFor();
    await page.waitForTimeout(8000);
    assert(await page.getByRole("button", { name: "Analyze strategy" }).isDisabled());
    await c.setOffline(false);
    for (const p of [page, other]) {
      await p.locator("[data-ai-credits]").filter({ hasText: "3 / 3" }).waitFor();
      assert(await p.getByRole("button", { name: "Analyze strategy" }).isEnabled());
      assert.equal(await p.locator("textarea").first().inputValue(), "استراتژی تست");
    }
    assert(counts.every((n) => n <= 6));
    console.log(
      "PASS two tabs, device clock jump, offline at expiry, server restores credits, strategy retained",
      counts,
    );
    await db.aiUsageEvent.updateMany({
      where: { userId: u.id },
      data: { createdAt: new Date(Date.now() - 86400000 + 6500) },
    });
    await page.evaluate(() => window.testChannel.postMessage("refresh"));
    await page.locator("[data-ai-credits]").filter({ hasText: "0 / 3" }).waitFor();
    const requests = counts[0];
    await page.locator("[data-ai-credits]").filter({ hasText: "3 / 3" }).waitFor();
    assert.equal(counts[0], requests + 1);
    console.log("PASS online expiry with a single refresh");
    const { context: zero } = await ctx("zero");
    assert.equal((await (await zero.request.get("/api/ai/usage")).json()).limit, 0);
    const { context: unlim } = await ctx("unlimited");
    const free = await unlim.newPage();
    await free.goto(path, { waitUntil: "domcontentloaded" });
    await free.locator("[data-ai-credits]").filter({ hasText: "Unlimited" }).waitFor({ timeout: 13000 });
    console.log("PASS zero and unlimited");
  } finally {
    await db.aiUsageEvent.updateMany({ where: { userId: u.id }, data: { createdAt: new Date() } });
    await change("fixed", "Asia/Tehran");
  }
}
main()
  .catch(async (e) => {
    console.error(e);
    console.log(
      (
        await page
          ?.locator("body")
          .innerText({ timeout: 2000 })
          .catch(() => "")
      )?.slice(-800),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    await db.$disconnect();
  });
