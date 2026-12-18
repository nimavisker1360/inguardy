// Run with a local preview and a JSON file of short-lived fixture cookies.
// --live checks guest redirects only. It never sends fixture cookies to production.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readFileSync, mkdirSync } from "node:fs";
const live = process.argv.includes("--live");
const base = live ? "https://inguardy.com" : process.argv.includes("--journey") ? "http://127.0.0.1:3186" : "http://127.0.0.1:3119";
let browser;
async function main() {
  const cookies = live
    ? {}
    : JSON.parse(readFileSync(process.env.PREMIUM_FIXTURE_FILE ?? 0, "utf8"));
  if (!live)
    for (const role of [
      "LEGACY",
      "EXPIRED",
      "FREE",
      "CLEAN",
      "COACH",
      "FULL_PATH",
      "TRIAL",
    ])
      assert(typeof cookies[role] === "string" && cookies[role].length > 0);
  browser = await chromium.launch({
    channel: process.argv.includes("--edge") ? "msedge" : "chrome",
    headless: true,
  });

  const results = [];
  const roles = live
    ? ["GUEST"]
    : [
        "GUEST",
        "LEGACY",
        "EXPIRED",
        "FREE",
        "CLEAN",
        "COACH",
        "FULL_PATH",
        "TRIAL",
      ];
  const jobs = roles.flatMap((role) => [390, 1440].map((w) => ({ role, w })));
  const run = async ({ role, w }) => {
    const mobile = w === 390;
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: w, height: mobile ? 844 : 960 },
      colorScheme: mobile ? "dark" : "light",
      isMobile: mobile,
      hasTouch: mobile,
      timezoneId: mobile ? "America/New_York" : "Europe/Istanbul",
    });
    try {
      if (cookies[role])
        await ctx.addCookies([
          {
            url: base,
            name: "better-auth.session_token",
            value: cookies[role],
          },
        ]);
      const page = await ctx.newPage();
      page.setDefaultTimeout(22000);
      page.setDefaultNavigationTimeout(50000);
      const errors = [],
        statuses = [],
        network = [];
      page.on("pageerror", (e) => {
        errors.push(e.name);
      });
      page.on("console", (m) => {
        if (
          m.type() === "error" ||
          /hydration|chunkloaderror|hydrated but/i.test(m.text())
        )
          errors.push(
            m
              .text()
              .match(
                /Minified React error #\d+|hydrat\w*|ChunkLoadError|RangeError|Failed to load resource/i,
              )?.[0] ?? "console error",
          );
      });
      page.on("response", (r) => {
        const u = new URL(r.url());
        if (u.origin !== base) return;
        if (
          r.status() >= 400 &&
          (u.pathname.startsWith("/_next/static/") ||
            u.pathname.startsWith("/api/billing") ||
            u.pathname.includes("/api/ai/usage"))
        )
          errors.push([u.pathname, r.status()]);
        if (u.pathname.startsWith("/api/billing")) statuses.push(r.status());
        if (u.pathname.startsWith("/api/") && u.pathname.includes("checkout"))
          network.push(r.status());
      });
      if (role === "GUEST") {
        for (const d of [30, 90, 180, 365]) {
          const r = await page.goto("/premium?days=" + d, {
            waitUntil: "domcontentloaded",
          });
          const u = new URL(page.url());
          assert.equal(u.pathname, "/login");
          assert.equal(u.searchParams.get("redirect"), "/premium?days=" + d);
          assert.equal(r.status(), 200);
        }
      } else {
        const expected = {
          LEGACY: "Pro Monthly",
          CLEAN: "Pro Monthly",
          EXPIRED: "Paid access expired",
          FREE: "Free access",
          COACH: "Inguardy Coach",
          FULL_PATH: "Inguardy Full Path",
          TRIAL: "Trial access follows",
        }[role];
        const active = !["EXPIRED", "FREE"].includes(role);
        const old = ["LEGACY", "EXPIRED"].includes(role);
        const button = (d) =>
          page.locator("#pricing [role=group] button").filter({hasText: d + " Days"});
        async function check(d) {
          const [a, b] = {
            30: ["49", "149"],
            90: ["129", "399"],
            180: ["239", "749"],
            365: ["419", "1,299"],
          }[d];
          await page.locator("#history").getByRole("heading", { name: "Billing History", exact: true }).waitFor();
          assert.equal(new URL(page.url()).searchParams.get("days"), String(d));
          assert.equal(await button(d).getAttribute("aria-pressed"), "true");
          assert.equal(await page.locator("#pricing article").count(),3);
          const cards = page.locator("#pricing article:not([data-kind=free])");
          assert.equal(await cards.count(), 2);
          for (const [index, m] of [a, b].entries())
            await cards
              .nth(index)
              .getByText("$" + m, { exact: true })
              .first()
              .waitFor();
          await page.getByText(expected, { exact: false }).first().waitFor();
          if (active) {
            await page.locator("[data-ai-credits]").waitFor();
            const member = page.locator('section[aria-labelledby="active-plan"]');
            const field = (label) => member.getByText(label, { exact: true }).locator("xpath=following-sibling::strong");
            assert.equal(await field("Remaining Days").innerText(), String(dto.current.remainingDays));
            assert((await field("Expiration Date").innerText()).trim().length > 0);
          }
          const t = await page.locator("#pricing").innerText();
          assert(
            !/Application error|NaN|undefined|Invalid Date|Invalid currency|This section could not load|Could not complete the request/i.test(
              t,
            ),
          );
          assert.equal(t.includes("USDT"), old);
          if (["COACH", "FULL_PATH"].includes(role)) {
            const same = role === "COACH" ? "coach" : "full";
            const renewal = page.locator('[data-kind="' + same + '"]');
            await renewal.getByRole("button", { name: "Renew Subscription", exact: true }).waitFor();
            assert((await renewal.innerText()).includes("Due before tax"));
            const plan = dto.plans.find((p) => p.slug === role + "_" + d + "D");
            assert.equal(Date.parse(plan.expires) - Date.parse(dto.current.end), d * 86400000);
          }
          if (role === "COACH") {
            const full = page.locator('[data-kind="full"]');
            assert((await full.innerText()).includes("Available after Coach expires"));
            assert.equal(await full.locator("[data-checkout]").count(), 0);
          }
          if (role === "FULL_PATH") {
            assert(t.includes("Included in Full Path") && t.includes("Your Full Path access is protected."));
            assert.equal(await page.locator('[data-kind="coach"] [data-checkout]').count(), 0);
          }
          if (["LEGACY", "CLEAN"].includes(role))
            assert(t.includes("Legacy plan") && t.includes("Schedule plan"));
          assert(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 1,
            ),
          );
        }
        const [response] = await Promise.all([
          page.waitForResponse((r) => r.url() === base + "/api/billing?account=1", {timeout: 50000}),
          page.goto("/premium?days=30", { waitUntil: "domcontentloaded" }),
        ]);
        assert.equal(response.status(), 200);
        const dto = await response.json();
        assert.equal(dto.plans.length, 8);
        assert.equal(dto.videos, dto.guide.technical.videos);
        assert(dto.videos > 0);
        if (role === "LEGACY" || role === "CLEAN") {
          assert.equal(dto.current.tier, null);
          assert.equal(dto.current.status, "MANUAL");
          assert.equal(dto.current.plan, "Pro Monthly");
          assert.equal(
            Date.parse(dto.plans.find((p) => p.slug === "COACH_30D").expires) -
              Date.parse(dto.current.end),
            30 * 86400000,
          );
        }
        if (role === "FREE" || role === "EXPIRED")
          assert.equal(dto.current, null);
        if (active)
          assert.equal(
            Date.parse(dto.current.end) - Date.parse(dto.current.start),
            30 * 86400000,
          );
        await check(30);
        if (!live && process.env.PRICING_SCREENSHOTS && role === "COACH") {
          mkdirSync(process.env.PRICING_SCREENSHOTS, {recursive:true});
          await page.screenshot({path: process.env.PRICING_SCREENSHOTS + "/premium-" + w + ".png",fullPage: true,animations:"disabled"});
        }
        for (const d of [90, 180, 365, 30]) {
          await button(d).click();
          await page.waitForURL(
            (u) => u.searchParams.get("days") === String(d),
          );
          await check(d);
          await page.reload({ waitUntil: "domcontentloaded" });
          await check(d);
        }
        assert(statuses.length >= 5 && statuses.every((x) => x === 200));
        assert.equal(network.length, 0);
      }
      assert.deepEqual(errors, []);
      console.log(
        "PASS",
        role,
        w,
        statuses.length,
        "billing, no JS or hydration errors",
      );
      results.push(role + "-" + w);
    } catch (e) {
      console.log(
        "FAIL",
        role,
        w,
        e.name,
        e.message?.slice(0, 175),
        e.stack
          ?.split("\n")
          .filter((s) => s.includes("premium-browser.mjs"))
          .slice(0, 2),
      );
      process.exitCode = 1;
    } finally {
      await ctx.close();
    }
  };
  async function worker() {
    while (jobs.length) await run(jobs.shift());
  }
  await Promise.all([worker(), worker()]);
  console.log("matrix passed", results.length, "of", roles.length * 2);
}
main()
  .catch((e) => {
    console.error(
      e.name,
      e.message?.slice(0, 150),
      e.stack?.split("\n").find((s) => s.includes(".cjs:")),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
  });
