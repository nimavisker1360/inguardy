import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  columns,
  keys,
  modes,
  enabled,
  allowed,
  definitions,
  effective,
  diff,
  matrixSchema,
  type Rights,
  type Key,
  type Matrix,
} from "../src/lib/entitlements";
import { routeFeatures } from "../src/server/entitlements/routes";
const sql = readFileSync(
  "prisma/migrations/20261217110000_entitlement_versions/migration.sql",
  "utf8",
);
const [free, coach, previous, full] = [
  ...sql.matchAll(/'(\{.*\})'::jsonb AS/g),
].map((m) => JSON.parse(m[1]) as Rights);
const matrix: Matrix = Object.fromEntries(
  columns.map((c) => [
    c,
    structuredClone(c === "FREE" ? free : c.startsWith("COACH") ? coach : full),
  ]),
);
const common: Key[] = [
  "dna",
  "profile",
  "recommendations",
  "placement",
  "radar",
];
const planned: Key[] = ["monthly", "mentor", "optimizer"];
const premium: Key[] = [
  "technical",
  "modules",
  "technicalQuiz",
  "path",
  "certificate",
];
test("Migration provides all modes and an immutable original Coach grant", () => {
  assert.equal(columns.length, 9);
  assert.deepEqual(
    new Set(
      Object.values(matrix).flatMap((r) => Object.values(r).map((x) => x.mode)),
    ),
    new Set(modes),
  );
  assert.ok(matrixSchema.safeParse(matrix).success);
  assert.ok(
    allowed(previous, "strategy", "advanced") &&
      enabled(previous, "path") &&
      allowed(previous, "weekly", "advanced"),
  );
  assert.ok(!allowed(coach, "strategy", "advanced"));
  assert.ok(!allowed(coach, "radar", "advanced"));
  assert.ok(allowed(full, "radar", "advanced"));
});
for (const [column, r] of Object.entries(matrix))
  test(column + " covers every registered feature", () => {
    assert.deepEqual(Object.keys(r).sort(), [...keys].sort());
    for (const k of keys) {
      const expected =
        column === "FREE"
          ? common.includes(k)
          : k !== "improvement" && !planned.includes(k) &&
            (!premium.includes(k) || column.startsWith("FULL_PATH"));
      assert.equal(enabled(r, k), expected, column + "/" + k);
      assert.equal(!definitions[k].ready, planned.includes(k));
    }
    if (column !== "FREE") {
      assert.equal(
        r.strategy.mode,
        column.startsWith("COACH") ? "limited" : "advanced",
      );
      for (const k of ["weekly", "behavior", "radar"] as const)
        assert.equal(
          r[k].mode,
          column.startsWith("COACH") ? "basic" : "advanced",
        );
      for (const k of ["journal", "checklists", "playbooks"] as const)
        assert.equal(r[k].mode, "unlimited");
    } else assert.equal(r.radar.mode, "limited");
  });
test("Unreleased and invalid changes cannot be published", () => {
  for (const edit of [
    (x: Matrix) => delete x.FREE,
    (x: Matrix) => (x.COACH_30D.improvement = {mode:"included"}),
    (x: Matrix) => (x.FREE.risk = { mode: "included" }),
    (x: Matrix) => (x.COACH_30D.technical = { mode: "included" }),
    (x: Matrix) => (x.FULL_PATH_365D.credits = { mode: "quota", limit: 0 }),
    (x: Matrix) => (x.FREE.profile = { mode: "included", limit: 1 }),
    ...planned.map(
      (k) => (x: Matrix) => (x.FULL_PATH_365D[k] = { mode: "included" }),
    ),
  ]) {
    const m = structuredClone(matrix);
    edit(m);
    assert.equal(matrixSchema.safeParse(m).success, false);
  }
});
test("Dependency revocation cascades without changing historical objects", () => {
  const m = structuredClone(matrix);
  m.COACH_90D.credits = { mode: "disabled" };
  assert.equal(diff(matrix, m).length, 1);
  const r = effective(m.COACH_90D);
  for (const k of [
    "assistant",
    "strategy",
    "runs",
    "drafts",
    "backtest",
    "explain",
    "behavior",
  ] as const)
    assert.equal(r[k].mode, "disabled");
  assert.equal(coach.credits.mode, "quota");
  assert.equal(
    effective({ ...full, foundations: { mode: "disabled" } }).certificate.mode,
    "disabled",
  );
});
test("Server routing uses specific permissions before parent permissions", () => {
  for (const [path, expected] of Object.entries({
    "/api/dashboard/challenges": "challenges",
    "/api/integrations/ctrader/start": "sync",
    "/api/journal/trades/a/checklists": "checklists",
    "/api/journal/trades/a/screenshots": "images",
    "/api/journal/playbooks/ai": "strategy",
    "/api/journal/analytics/weekly-report": "weekly",
    "/api/journal/analytics/discipline": "behavior",
    "/api/trades/t/ai-chat": "chat",
    "/dashboard/academy/certificate": "certificate",
    "/api/trading-accounts/id/sync": "sync",
    "/api/backtest/candles": "history",
    "/api/risk-guardian/id": "risk",
    "/api/reports/journal": "export",
    "/api/daily-journals": "daily",
    "/dashboard/tilt-check": "tilt",
    "/api/prop-firms": "prop",
    "/api/journal/import": "journal",
    "/api/backtest/sessions": "replay",
  })) {
    const req = routeFeatures(path, new URLSearchParams("format=csv"));
    assert.ok(req.includes(expected as Key), path);
    assert.ok(!req.every((k) => enabled(free, k)));
  }
});
