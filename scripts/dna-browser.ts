import { member, courses } from "./dna-fixture";
import { day } from "../src/lib/billing";
import { source } from "../src/server/dna/seed";
import { reportFor } from "../src/server/dna/report";
import { draw } from "../src/server/dna/engine";
import { json } from "../src/server/dna/model";
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright-core";
import { hashPassword } from "better-auth/crypto";
import { PrismaClient } from "@prisma/client";
import { mkdirSync } from "node:fs";
const base = process.env.BETTER_AUTH_URL!;
assert(["http://127.0.0.1:3195", "http://127.0.0.1:3196"].includes(base));
assert.equal(
  process.env.DATABASE_URL,
  "postgresql://dna@127.0.0.1:55974/inguardy_academy_test_dna",
);
const db = new PrismaClient(),
  out = "audit-screenshots/dna-en/";
mkdirSync(out, { recursive: true });
async function login(p: Page, admin = false, ui = false) {
  const id = crypto.randomUUID(),
    email = id + "@dna.test",
    password = crypto.randomUUID();
  await db.user.create({
    data: {
      id,
      email,
      name: "QA",
      emailVerified: true,
      role: admin ? "ADMIN" : "USER",
      accounts: {
        create: {
          accountId: id,
          providerId: "credential",
          password: await hashPassword(password),
        },
      },
    },
  });
  if (ui) {
    await p.locator("#email").fill(email);
    await p.locator("#password").fill(password);
    await button(p, "Sign In").click();
    await p.waitForURL("**/assessment*");
    return id;
  }
  const res = await p.request.post(base + "/api/auth/sign-in/email", {
    data: { email, password },
    headers: { Origin: base },
  });
  assert.equal(res.status(), 200);
  return id;
}
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const shot = async (p: Page, name: string) => {
  await p.waitForTimeout(350);
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  await p.screenshot({ path: out + name + ".png", fullPage: true });
};
async function english(p: Page) {
  assert.doesNotMatch(await p.locator("body").innerText(), /[\u0600-\u06ff]/);
  assert.equal(await p.locator('[lang="en"][dir="ltr"]').count() > 0, true);
}
async function main() {
  await courses();
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.ACADEMY_TEST_CHROMIUM,
  });
  try {
    const ctx = await browser.newContext({
        viewport: { width: 1360, height: 940 },
      }),
      p = await ctx.newPage();
    p.setDefaultTimeout(80000);
    await ctx.route("**/*", (r) =>
      r.request().url().startsWith(base) ? r.continue() : r.abort(),
    );
    const errors: string[] = [];
    p.on("response", async (res) => {
      if (res.url().includes("/api/assessment") && res.status() === 200) {
        const raw = await res.text().catch(() => "");
        if (/"(correct|points|reason|rules|tag|weights|items)":/.test(raw))
          errors.push("private data");
      }
    });
    p.on("pageerror", (e) => console.error(e.message.slice(0, 200)));
    await p.route("**/*", (r) =>
      r.request().url().startsWith(base) ? r.continue() : r.abort(),
    );
    await p.goto(base + "/pricing");
    await p.locator('#pricing [data-kind="free"] a[href="/assessment"]').first().click();
    await p.waitForURL("**/login?redirect=*");
    const uid = await login(p, false, true);
    const mobile = { width: 360, height: 820 },
      desktop = { width: 1360, height: 940 };
    assert.equal(
      (await p.request.get(base + "/api/admin/assessment")).status(),
      403,
    );
    await button(p, "Start assessment").waitFor();
    await shot(p, "start-en");
    await button(p, "Theme").click();
    await shot(p, "start-en-light");
    await button(p, "Theme").click();
    await p.setViewportSize(mobile);
    await p.goto(base + "/assessment?lang=fa");
    await button(p, "Start assessment").waitFor();
    await english(p);
    await shot(p, "start-en-mobile");
    await p.setViewportSize(desktop);
    await button(p, "Start assessment").click();
    await p.locator("input[type=radio]").first().waitFor();
    const route = base + "/api/assessment";
    await p.route(route, (r) => r.abort(), { times: 1 });
    await p.locator("input[type=radio]").first().click();
    await button(p, "Retry").click();
    await button(p, "Next").click();
    await p.getByText("Question 2 of 15").waitFor();
    await button(p, "Previous").click();
    await p.getByText("Question 1 of 15").waitFor();
    await p.locator("input[type=radio]").last().click();
    await button(p, "Next").click();
    await p.getByText("Question 2 of 15").waitFor();
    await button(p, "Save & exit").click();
    await button(p, "Resume assessment").click();
    await p.getByText("Question 2 of 15").waitFor();
    await p.reload();
    await p.getByText("Question 2 of 15").waitFor();
    const tab = await p.context().newPage();
    await tab.goto(p.url());
    await tab.getByText("Question 2 of 15").waitFor();
    await p.locator("input[type=radio]").first().click();
    await button(p, "Next").click();
    await tab.locator("input[type=radio]").last().click();
    await button(tab, "Reload").waitFor();
    await tab.close();
    console.log(
      "PASS guest, login, network retry, save/exit, resume, refresh, stale tab",
    );
    async function complete(size: number, from = 1, capture = false) {
      for (let i = from; i <= size; i++) {
        await p
          .getByText("Question " + i + " of " + size)
          .first()
          .waitFor();
        await english(p);
        const options = p.locator("input[type=radio]");
        if (capture && i === 6) {
          await shot(p, "chart-en");
          await button(p, "Zoom in").click();
          await p.locator("figure summary").click();
          await p.locator("figure table").waitFor();
          await p.locator("figure summary").click();
          await button(p, "Reset").click();
          await p.setViewportSize(mobile);
          await shot(p, "chart-en-mobile");
          await english(p);
          assert(
            await p
              .locator("figure [role=group]")
              .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          );
          await button(p, "Zoom in").click();
          assert(
            await p
              .locator("figure [role=group]")
              .evaluate((el) => el.scrollWidth > el.clientWidth),
          );
          await button(p, "Reset").click();
          await p.setViewportSize(desktop);
        }
        if (i === 3 && capture) {
          await p.route(
            route,
            async (r) => {
              await new Promise((ok) => setTimeout(ok, 900));
              await r.continue();
            },
            { times: 1 },
          );
          await options.first().focus();
          await p.keyboard.press("Space");
          await p.getByText("Saving…").waitFor();
        } else await options.nth(i >= size - 1 ? 3 : 0).click();
        await button(p, i === size ? "Review" : "Next").click();
      }
      await p.getByText("Review answers").waitFor();
      await button(p, "Submit assessment").click();
      await p.getByTestId("dna-report").waitFor();
      await p.getByTestId("plans").waitFor();
    }
    await complete(15, 3, true);
    const report = p.url(),
      rid = new URL(report).searchParams.get("id")!;
    assert.equal(await db.subscription.count({ where: { userId: uid } }), 0);
    assert.equal(
      (
        await p.request.post(route, {
          headers: { Origin: base },
          data: { op: "submit", id: rid, sequence: 0 },
        })
      ).status(),
      200,
    );
    assert(!(await p.content()).includes(source().items[9].reason!.en));
    await p
      .getByTestId("dna-report")
      .screenshot({ path: out + "report-en.png" });
    await p.getByTestId("plans").screenshot({ path: out + "plans-en.png" });
    await p.setViewportSize(mobile);
    await shot(p, "report-en-mobile");
    await english(p);
    await p.getByTestId("plans").screenshot({ path: out + "plans-en-mobile.png" });
    await p.setViewportSize(desktop);
    assert.equal(await p.locator("[data-plan]").count(), 8);
    console.log(
      "PASS complete, keyboard, delay, privacy, English responsive views",
    );
    let slug = "";
    await p.route(base + "/api/billing/checkout", async (r) => {
      const body = r.request().postDataJSON();
      assert.deepEqual(Object.keys(body).sort(), ["key", "slug"]);
      slug = body.slug;
      await r.fulfill({
        json: {
          orderId: "mock",
          sessionId: "ch_fake",
          purchaseUrl: "https://whop.com/checkout/ch_fake/",
        },
      });
    });
    await p.route("https://whop.com/checkout/ch_fake/", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: "<p>Simulated checkout</p>",
      }),
    );
    for (const tier of ["COACH", "FULL_PATH"])
      for (const days of [30, 90, 180, 365]) {
        const plan = tier + "_" + days + "D";
        await p.locator('[data-plan="' + plan + '"]').click();
        await p.locator('[data-checkout="' + plan + '"]').waitFor();
        assert(
          p.url().includes("days=" + days) && p.url().includes("plan=" + plan),
        );
        assert.equal(await p.locator('[data-checkout="' + plan + '"]').isEnabled(), true);
        await p.locator('[data-checkout="' + plan + '"]').click();
        await p.getByText("Simulated checkout").waitFor();
        assert.equal(slug, plan);
        await p.goto(report);
      }
    assert.equal(await db.checkoutOrder.count({ where: { userId: uid } }), 0);
    assert.equal(await db.subscription.count({ where: { userId: uid } }), 0);
    console.log("PASS 8 mock checkouts, return without purchase");
    await member(uid, "FULL_PATH");
    await p.goto(report);
    const lesson = p.locator('[href*="course=inguardy-technical-analysis"]');
    await lesson.waitFor();
    assert.equal(await p.locator("[data-plan]").count(), 0);
    await lesson.click();
    await p.waitForURL("**/dashboard/academy*");
    await p.getByText("Technical Analysis", { exact: false }).first().waitFor();
    await p.goto(base + "/assessment");
    await button(p, "Start Supplement").click();
    await complete(10);
    console.log("PASS active Full Path, lesson and supplement");
    const ctx2 = await browser.newContext({ viewport: mobile, hasTouch: true });
    await ctx2.route("**/*", (r) =>
      r.request().url().startsWith(base) ? r.continue() : r.abort(),
    );
    const other = await ctx2.newPage();
    other.setDefaultTimeout(80000);
    const oid = await login(other);
    assert.equal((await other.request.get(route + "?id=" + rid)).status(), 404);
    assert.equal(
      (
        await other.request.post(route, {
          data: { op: "read", id: rid },
          headers: { Origin: base },
        })
      ).status(),
      404,
    );
    const f = source(),
      sample = draw(f, []),
      answers = Object.fromEntries(sample.map((q) => [q.id, q.order[0]])),
      revisionId = (
        await db.dnaRevision.findFirstOrThrow({
          where: { published: true },
          orderBy: { id: "desc" },
        })
      ).id;
    await db.dnaAttempt.create({
      data: {
        sample: json(sample),
        answers,
        revisionId,
        kind: "initial_assessment",
        userId: oid,
        excluded: true,
        algorithm: "dna-1",
        startedAt: new Date(Date.now() - 31 * day),
        submittedAt: new Date(Date.now() - 30 * day - 2000),
        result: json(reportFor(f, sample, answers)),
      },
    });
    await other.goto(base + "/assessment?lang=fa");
    await button(other, "Start assessment").tap();
    await other.locator("input[type=radio]").first().tap();
    await button(other, "Next").tap();
    await other.getByText(/Question 2 of 15/).waitFor();
    await member(oid);
    await other.goto(base + "/assessment");
    await button(other, "Start Monthly review").click();
    await other.getByText("Question 1 of 10").waitFor();
    await shot(other, "monthly-mobile");
    console.log("PASS ownership, 30-day retake, touch, monthly");
    await ctx2.close();
    const admin = await browser.newPage({ viewport: desktop });
    await admin.route("**/*", (r) =>
      r.request().url().startsWith(base) ? r.continue() : r.abort(),
    );
    admin.setDefaultTimeout(80000);
    await login(admin, true);
    await admin.goto(base + "/admin/academy/assessment");
    await button(admin, "Questions").waitFor();
    await shot(admin, "admin-en");
    await button(admin, "فارسی").click();
    await shot(admin, "admin-fa");
    await admin.setViewportSize(mobile);
    await shot(admin, "admin-fa-mobile");
    await button(admin, "نتایج").click();
    await admin.getByText(/^خرید تأییدشده/).waitFor();
    await admin.setViewportSize(desktop);
    await shot(admin, "results-fa");
    await button(admin, "آزمون نمونه").click();
    await button(admin, "شروع شبیه‌سازی خصوصی").click();
    for (let i = 0; i < 15; i++)
      await admin.locator("input[type=radio]").first().click();
    await button(admin, "پیش‌نمایش گزارش").click();
    await admin.getByTestId("plans").waitFor();
    assert.equal(await admin.locator("[data-plan]").count(), 0);
    console.log("PASS private admin simulation");
    assert.deepEqual(errors, []);
    console.log("PASS admin and aggregate results");
  } finally {
    await browser.close();
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
