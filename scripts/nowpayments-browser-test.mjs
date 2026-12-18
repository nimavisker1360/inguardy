// Isolated component harness. All navigation and API requests stay inside Playwright.
import { chromium } from "playwright-core";
import { build } from "esbuild";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
async function run() {
  const entry = `
 import {createRoot} from 'react-dom/client'
 import {CryptoBilling} from './src/app/premium/crypto-billing'
 createRoot(document.getElementById('app')).render(<CryptoBilling enabled plans={[{id:"p",name:"Premium",durationDays:30,priceUSDT:"15.25"}]} selected="p" select={()=>{}}><span>Direct</span></CryptoBilling>)`;
  const js = await build({
    stdin: { contents: entry, resolveDir: process.cwd(), loader: "tsx" },
    bundle: true,
    jsx: "automatic",
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "isolated",
        setup(b) {
          b.onResolve(
            { filter: /^(next\/(navigation|link)|@\/lib\/language-context)$/ },
            ({ path }) => ({ path, namespace: "mock" }),
          );
          b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
            resolveDir: process.cwd(),
            contents:
              "export function useLanguage(){return {language:document.documentElement.lang}};export function useRouter(){return {refresh(){}}};export default function Link({children,href}){return <a href={href}>{children}</a>}",
            loader: "jsx",
          }));
        },
      },
    ],
  });
  const file = path.resolve("src/app/globals.css");
  const css = await postcss([tailwind()]).process(
    fs
      .readFileSync(file, "utf8")
      .replace(
        'source("../");',
        'source(none);\n@source "./premium/crypto-billing.tsx";\n@source "../components/ui/button.tsx";',
      ),
    { from: file },
  );
  const browser = await chromium.launch({
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  });
  try {
    for (const [width, lang] of [
      [375, "fa"],
      [768, "en"],
      [1366, "en"],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 940 } });
      const fa = lang === "fa";
      let created = 0,
        finished = false;
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        assert.equal(url.origin, "https://local.test");
        if (url.pathname === "/premium")
          return route.fulfill({
            contentType: "text/html",
            body:
              '<!doctype html><html lang="' +
              lang +
              '" class="' +
              (fa ? "dark" : "") +
              '"><meta charset="UTF-8"><style>' +
              css.css +
              '</style><body class="bg-background text-foreground"><main id="app" class="p-4"></main><script src="/app.js"></script></body></html>',
          });
        if (url.pathname === "/app.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: js.outputFiles[0].text,
          });
        if (url.pathname.endsWith("history"))
          return route.fulfill({ json: { items: [], direct: [] } });
        if (url.pathname.endsWith("create")) created++;
        return route.fulfill({
          json: {
            id: "attempt",
            orderId: "order",
            planId: "p",
            name: "Premium",
            days: 30,
            total: "15.25",
            original: "15.25",
            discount: "0.00",
            expected: "15.250001",
            status: finished ? "finished" : "waiting",
            address: "TNDFkiSmBQorNFacb3735q8MnT29sn8BLn",
            expiresAt: new Date(Date.now() + 90000),
            createdAt: new Date(),
            serverTime: new Date(),
            activatedAt: finished ? new Date() : null,
            until: finished ? new Date() : null,
          },
        });
      });
      await page.goto("https://local.test/premium");
      const crypto = page.getByText(fa ? "پرداخت رمزارزی" : "Pay with Crypto");
      assert.equal(await crypto.getAttribute("aria-pressed"), "true");
      await page.getByText(fa ? "انتقال مستقیم" : "Direct transfer").click();
      await page.getByText("Direct", { exact: true }).waitFor();
      await crypto.click();
      await page
        .getByText(fa ? "ایجاد پرداخت USDT TRC20" : "Create USDT TRC20 payment")
        .click();
      for (let i = 0; i < 2; i++) {
        if (i) await page.reload();
        await page.getByText("15.250001 USDT").waitFor();
        assert.equal(await page.locator("section svg title").count(), 1);
        assert.equal(
          await page.locator("[dir]").first().getAttribute("dir"),
          fa ? "rtl" : "ltr",
        );
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      }
      assert.equal(created, 1);
      finished = true;
      await page
        .getByText(fa ? "بررسی وضعیت پرداخت" : "Check payment status")
        .click();
      await page
        .getByText(fa ? "رسید پرداخت" : "Payment receipt", { exact: true })
        .waitFor();
      await page.close();
      console.log("checkout passed", width, lang);
    }
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
