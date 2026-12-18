import { evidence } from "./preflight";
import { billingEmail, billingKinds } from "./notices";
import { cancellationChange } from "./events";
import { upgradeEnabled } from "./upgrade";
import { approvedPrice } from "../whop-core";
import { readdir } from "node:fs/promises";
import prisma from "@/lib/prisma";
import { whopEnabled } from "@/lib/billing";
import { client, validOffer, mismatch, account } from "./catalog";
import { configuration } from "../whop-sandbox/api";
import { automated } from "../whop-sandbox/testing";
import { quotes } from "../whop-sandbox/quotes";

type Status = "PASS" | "WARNING" | "BLOCKED" | "FAIL" | "NOT TESTED";
export const sources = [
  "Automatically Verified",
  "Manually Verified",
  "Sandbox Verified",
  "Production Verified",
  "Not Tested",
] as const;
type Source = (typeof sources)[number];
const [auto, manual, sandbox, production, untested] = sources;
export async function readiness() {
  const checks: {
    name: string;
    status: Status;
    note: string;
    source: Source;
    supporting: Source[];
  }[] = [];
  const owner = await evidence();
  const lab = owner?.labRun;
  const templates = billingKinds.every((kind) => {
    const { subject, text, html } = billingEmail(kind);
    return (
      subject.startsWith("Inguardy") &&
      text.includes("https://inguardy.com/premium") &&
      html.includes('dir="rtl"') &&
      html.includes('href="https://inguardy.com/premium"')
    );
  });
  const add = (
    name: string,
    status: Status,
    note: string,
    source: Source = auto,
    supporting: Source[] = [],
  ) => {
    checks.push({
      name,
      status,
      note,
      source: status === "NOT TESTED" ? untested : source,
      supporting: supporting.filter(
        (s) => s !== source || status === "NOT TESTED",
      ),
    });
  };
  const env = process.env;
  const webhook =
    !!env.WHOP_WEBHOOK_SECRET?.trim() &&
    env.WHOP_WEBHOOK_SECRET === env.WHOP_WEBHOOK_SECRET?.trim() &&
    env.WHOP_WEBHOOK_SECRET !== env.WHOP_SANDBOX_WEBHOOK_SECRET &&
    env.WHOP_WEBHOOK_SECRET !== env.WHOP_API_KEY;
  const api = !!env.WHOP_API_KEY?.trim();
  const plans = (
    await prisma.plan.findMany({ where: { tier: { not: null } } })
  ).filter(validOffer);
  const clientApi = api ? client() : null;
  const probes = await Promise.all(
    plans.map(async (p) => {
      try {
        if (!clientApi) return null;
        const v = await clientApi.plans.retrieve({ id: p.whopVariant! });
        const m = v.effective_payment_method_configuration;
        return {
          id:
            v.id === p.whopVariant &&
            v.account?.id === account &&
            v.product?.id === p.whopProduct,
          issue: mismatch(p, v),
          active: p.isActive && !!p.syncAt && !p.syncError,
          slug: p.slug,
          currency: v.currency,
          price: v.initial_price,
          expected: approvedPrice(p.tier, p.durationDays),
          methods: (m?.enabled ?? []).filter((x) => !m?.disabled?.includes(x)),
        };
      } catch {
        return null;
      }
    }),
  );
  const seen = probes.filter((v) => v !== null);
  const verified =
    seen.length === 8 &&
    plans.length === 8 &&
    new Set(plans.map((p) => p.whopVariant)).size === 8 &&
    seen.every((v) => v.id);
  const errors = seen.filter((v) => v.issue || !v.active);
  const [
    signed,
    failed,
    paid,
    refunds,
    notifications,
    mailIssues,
    missing,
    events,
    duplicates,
    auditOnly,
    refundedGrants,
    cardPayments,
    unresolved,
    upgrades,
  ] = await Promise.all([
    prisma.checkoutEvent.count({
      where: {
        fingerprint: { startsWith: "whop:" },
        processedAt: { not: null },
        attempt: { provider: "whop", environment: "production" },
      },
    }),
    prisma.checkoutEvent.count({
      where: {
        fingerprint: { startsWith: "whop:" },
        processedAt: null,
        retries: { gt: 0 },
      },
    }),
    prisma.checkoutAttempt.count({
      where: {
        provider: "whop",
        environment: "production",
        status: { in: ["paid", "partial_refund"] },
      },
    }),
    prisma.checkoutAttempt.count({
      where: {
        provider: "whop",
        environment: "production",
        status: "refunded",
      },
    }),
    prisma.billingNotice.count({
      where: { mail: "sent", kind: { in: [...billingKinds] } },
    }),
    prisma.billingNotice.count({
      where: {
        OR: [
          { mail: "delivery_review" },
          { mail: "sending", dueAt: { lt: new Date(Date.now() - 3600000) } },
        ],
      },
    }),
    prisma.checkoutAttempt.count({
      where: {
        provider: "whop",
        environment: "production",
        status: { in: ["paid", "partial_refund"] },
        OR: [
          { order: { subscriptionId: null } },
          { order: { fulfilledAt: null } },
          { confirmedAt: null },
          { review: { not: null } },
        ],
      },
    }),
    prisma.checkoutEvent.count({
      where: {
        fingerprint: { startsWith: "whop:" },
        processedAt: { not: null },
      },
    }),
    prisma.$queryRaw<{ ok: boolean }[]>`SELECT EXISTS (
      SELECT 1 FROM pg_index i JOIN pg_class t ON t.oid=i.indrelid
      JOIN pg_namespace n ON n.oid=t.relnamespace
      JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=i.indkey[0]
      WHERE n.nspname=current_schema() AND t.relname='CheckoutEvent'
      AND i.indisunique AND i.indisvalid AND i.indpred IS NULL
      AND i.indnkeyatts=1 AND a.attname='fingerprint') AS ok`.catch(() => []),
    prisma.checkoutEvent.count({
      where: {
        kind: cancellationChange,
        attemptId: null,
        processedAt: { not: null },
        fingerprint: { startsWith: "whop:" },
      },
    }),
    prisma.checkoutAttempt.count({
      where: {
        provider: "whop",
        environment: "production",
        status: "refunded",
        order: { subscription: { is: { status: "CANCELED" } } },
      },
    }),
    prisma.checkoutAttempt.count({
      where: {
        provider: "whop",
        environment: "production",
        method: "card",
        status: { in: ["paid", "partial_refund"] },
        confirmedAt: { not: null },
        review: null,
        order: { subscriptionId: { not: null }, fulfilledAt: { not: null } },
      },
    }),
    prisma.checkoutEvent.count({
      where: {
        fingerprint: { startsWith: "whop:" },
        processedAt: null,
        createdAt: { lt: new Date(Date.now() - 300000) },
      },
    }),
    prisma.checkoutEvent.count({
      where: {
        kind: "upgrade.spend.v1",
        processedAt: { not: null },
        attempt: {
          provider: "whop",
          environment: "production",
          status: "paid",
          review: null,
          order: { subscriptionId: { not: null } },
        },
      },
    }),
  ]);
  const migrations = await prisma.$queryRaw<
    { migration_name: string; finished: boolean }[]
  >`SELECT migration_name,finished_at IS NOT NULL AS finished FROM _prisma_migrations WHERE rolled_back_at IS NULL`.catch(
    () => [],
  );
  const expected = (
    await readdir("prisma/migrations", { withFileTypes: true }).catch(() => [])
  ).filter((x) => x.isDirectory());
  const suite = automated(await quotes());
  const passes = suite.filter((x) => x.status === "PASS").length;
  const result = (name: string) =>
    suite.some((x) => x.name === name && x.status === "PASS");
  const methods =
    seen[0]?.methods.filter((m) => seen.every((p) => p.methods.includes(m))) ??
    [];
  add(
    "Production API Configuration",
    !api
      ? "BLOCKED"
      : seen.length === 0
        ? "FAIL"
        : seen.length === 8
          ? "PASS"
          : "WARNING",
    seen.length + " of 8 live plan reads succeeded",
    production,
  );
  const delivered = !!webhook && signed + auditOnly > 0;
  const confirmed = webhook ? owner?.webhookConfirmedAt : undefined;
  add(
    "Production Webhook Configuration",
    !webhook ? "BLOCKED" : delivered || confirmed ? "PASS" : "NOT TESTED",
    !webhook
      ? "Missing or unsafe signing configuration"
      : signed +
          " matched deliveries · " +
          auditOnly +
          " audit-only changes" +
          (confirmed
            ? " · Owner confirmed active " + confirmed.slice(0, 10)
            : ""),
    delivered ? production : confirmed ? manual : webhook ? untested : auto,
    delivered && confirmed ? [manual] : [],
  );
  add(
    "Webhook Signature Verification",
    !webhook ? "BLOCKED" : delivered ? "PASS" : "NOT TESTED",
    delivered
      ? "Signed delivery processed on production endpoint"
      : "Awaiting a signed delivery from Whop. Local tests do not prove remote key agreement.",
    webhook ? production : auto,
    lab ? [sandbox] : [],
  );
  add(
    "All 8 Plan IDs",
    !api ? "BLOCKED" : !verified || errors.length ? "FAIL" : "PASS",
    verified
      ? "8 IDs matched. " +
          errors
            .map(
              (x) =>
                x.slug +
                " · " +
                (x.price !== x.expected
                  ? "expected USD " + x.expected + ", Whop " + x.price
                  : x.issue || "inactive"),
            )
            .join(", ")
      : "Check account ownership and access to all 8 variants.",
    production,
  );
  add(
    "Currency Configuration",
    !verified
      ? "BLOCKED"
      : seen.every((x) => x.currency === "usd")
        ? "PASS"
        : "FAIL",
    "Expected USD for all plans",
    production,
  );
  add(
    "Payment Methods",
    !verified
      ? "BLOCKED"
      : !methods.includes("card")
        ? "FAIL"
        : cardPayments
          ? "PASS"
          : "WARNING",
    "Public card checkout · " +
      cardPayments +
      " matched card purchases · API options " +
      methods.join(", ") +
      (owner?.checkoutCardObservedAt
        ? " · Hosted form seen " + owner.checkoutCardObservedAt.slice(0, 10)
        : "") +
      " · Wallet acceptance separate",
    cardPayments ? production : auto,
    owner?.checkoutCardObservedAt ? [manual] : [],
  );
  add(
    "Database Migrations",
    !expected.length
      ? "BLOCKED"
      : expected.every((x) =>
            migrations.some((m) => m.migration_name === x.name && m.finished),
          ) && migrations.every((m) => m.finished)
        ? "PASS"
        : "FAIL",
    migrations.filter((m) => m.finished).length +
      " applied · " +
      expected.length +
      " expected",
  );
  const isolated: Source[] = lab ? [sandbox] : [];
  add(
    "Subscription Entitlements",
    missing ? "FAIL" : paid ? "PASS" : "NOT TESTED",
    paid + " paid attempts · " + missing + " incomplete grants or reviews",
    production,
    isolated,
  );
  add(
    "Upgrade Credit Handling",
    !upgradeEnabled()
      ? "BLOCKED"
      : !result("Credit reset chain")
        ? "FAIL"
        : upgrades
          ? "PASS"
          : "NOT TESTED",
    (upgradeEnabled()
      ? "Enabled"
      : "Disabled pending approval and permissions") +
      " · " +
      upgrades +
      " verified credit entries",
    upgradeEnabled() ? production : auto,
    result("Credit reset chain") ? [sandbox] : [],
  );
  add(
    "Refund Handling",
    !result("Duplicate Refund")
      ? "FAIL"
      : !refunds
        ? "NOT TESTED"
        : refundedGrants === refunds
          ? "PASS"
          : "WARNING",
    refundedGrants +
      " canceled grants for " +
      refunds +
      " full refunds · confirm financial settlement separately",
    production,
    isolated,
  );
  add(
    "Duplicate Payment Protection",
    !duplicates[0]?.ok || !result("Duplicate Webhook")
      ? "FAIL"
      : lab
        ? "PASS"
        : "WARNING",
    "Unique event index and isolated replay" +
      (lab
        ? " · Concurrent renewal checked on this build"
        : " · Build-specific concurrency check pending") +
      " · No live replay inferred",
    auto,
    isolated,
  );
  add(
    "Sandbox Isolation",
    configuration() && result("Successful Payment") ? "PASS" : "BLOCKED",
    "Independent credentials and in-memory simulation",
    auto,
    result("Successful Payment") ? [sandbox] : [],
  );
  add(
    "Email Notifications",
    !templates || mailIssues ? "FAIL" : notifications ? "PASS" : "NOT TESTED",
    notifications +
      " accepted by mail service · " +
      mailIssues +
      " require review · " +
      (templates ? "6 templates rendered" : "template issue") +
      " · Inbox delivery unverified",
    notifications ? production : auto,
    isolated,
  );
  add(
    "Error Monitoring",
    failed || unresolved ? "FAIL" : lab ? "PASS" : "WARNING",
    failed +
      " retry failures · " +
      unresolved +
      " overdue events · " +
      (lab
        ? "Retry log and recovery tested locally"
        : "Recovery test pending") +
      " · External alerts excluded",
    auto,
    isolated,
  );
  add(
    "Audit Logs",
    delivered && events ? "PASS" : events ? "WARNING" : "NOT TESTED",
    events +
      " processed signed events · " +
      auditOnly +
      " cancellation flag changes · no payment inferred",
    production,
    isolated,
  );
  add(
    "Latest Automated Test Results",
    passes === 25 ? "PASS" : "FAIL",
    passes + "/25 isolated Sandbox scenarios · run during this check",
    sandbox,
  );
  return {
    checks,
    sources,
    labAt: lab?.at,
    ready:
      whopEnabled() &&
      checks.length === 16 &&
      checks.every((c) => c.status === "PASS"),
    at: Date.now(),
    enabled: whopEnabled(),
  };
}
