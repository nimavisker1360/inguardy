// Run only against the isolated preview. The fixture is supplied on stdin.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  { chromium } = require("playwright-core");
const base = "http://127.0.0.1:3186";
const { ordinary } = JSON.parse(fs.readFileSync(0, "utf8"));
assert(ordinary.email.endsWith("@example.test"));
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const ctx = await b.newContext({ viewport: { width: 1366, height: 940 } });
    async function api(path, body) {
      const r = await ctx.request.fetch(base + path, {
        method: body ? "POST" : "GET",
        headers: { origin: base },
        data: body,
        maxRedirects: 0,
      });
      assert.equal(r.status(), 200, path + " " + r.status());
      return r.json();
    }
    await api("/api/auth/sign-in/email", {
      email: ordinary.email,
      password: ordinary.password,
    });
    const p = await ctx.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.name));
    let checkout = null;
    await p.route("**/api/billing/checkout", (r) => {
      checkout = r.request().postDataJSON();
      return r.fulfill({ status: 409, json: { error: "preview-only" } });
    });
    const visit = async (path) => {
      await p.goto(base + path, { waitUntil: "domcontentloaded" });
      await p.locator("[data-kind=coach]").waitFor();
    };
    const account = await api("/api/billing?account=1");
    assert(!account.current);
    assert(!account.guide.upgrade);
    const dna = (body) => api("/api/assessment", body);
    if (!account.guide.result) {
      await visit("/premium");
      await p.locator('[data-kind=free] a[href="/assessment"]').first().click();
      await p.waitForURL("**/assessment");
      let { form } = await dna({ op: "start", kind: "initial_assessment" });
      assert.equal(form.questions.length, account.guide.assessment);
      for (let i = 0; i < form.questions.length; i++) {
        const q = form.questions[i],
          option = q.options.find((o) => o.id === "full") ?? q.options[0];
        form = (
          await dna({
            op: "save",
            id: form.id,
            sequence: form.sequence,
            question: q.id,
            option: option.id,
            cursor: i + 1,
          })
        ).form;
      }
      const { report } = await dna({
        op: "submit",
        id: form.id,
        sequence: form.sequence,
      });
      assert.equal(report.recommendation.plan, "FULL_PATH");
    }
    await visit("/pricing");
    await p.getByText(/Recommended for you.*Full Path/).waitFor();
    await p.getByText("View My Results", { exact: true }).first().click();
    await p.waitForURL(
      (u) => u.pathname === "/assessment" && u.searchParams.has("id"),
    );
    await p.locator("a[data-plan]").first().waitFor();
    assert(!/save \$0/i.test(await p.locator("body").innerText()));
    console.log("PASS stored DNA recommendation and report link");
    await visit("/premium?days=180&plan=COACH_180D");
    await p.locator("[data-checkout=COACH_180D]").click();
    await p
      .waitForResponse((r) => r.url().includes("/api/billing/checkout"), {
        timeout: 1500,
      })
      .catch(() => {});
    assert.equal(checkout.slug, "COACH_180D");
    assert(!checkout.acceptedDue);
    assert(!("price" in checkout));
    const now = Date.now(),
      date = (d) => new Date(now + d * 86400000).toISOString();
    let scenario = "active";
    await p.route("**/api/billing?account=1", async (r) => {
      const data = structuredClone(account);
      data.serverTime = date(0);
      if (scenario === "expired") {
        data.expired = date(-1);
        data.current = null;
      } else {
        data.current = {
          status: "ACTIVE",
          tier: "COACH",
          plan: "Inguardy Coach",
          start: date(-15),
          periodEnd: date(15),
          end: date(45),
          remainingDays: 45,
          renewals: 1,
        };
        for (const row of data.plans)
          if (row.tier === "FULL_PATH") {
            row.enabled = false;
            row.credit = 24.5;
            row.difference = row.price - row.credit;
          }
      }
      await r.fulfill({ json: data });
    });
    await visit("/premium");
    const upgrade = p.locator("[data-checkout=FULL_PATH_180D]");
    assert(await upgrade.isDisabled());
    await p.getByText("Renew Subscription", { exact: true }).waitFor();
    await p.getByText(/45 days remaining/).waitFor();
    await p.getByText("View Billing History").click();
    await p.waitForURL("**/premium#history");
    scenario = "expired";
    await visit("/premium");
    await p.getByText(/Paid access expired/).waitFor();
    assert.equal(errors.length, 0, errors);
    console.log(
      "PASS mocked request body, disabled public upgrade, active renewal summary, expiry and history",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 340));
  process.exitCode = 1;
});
