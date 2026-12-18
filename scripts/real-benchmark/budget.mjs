import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { contract, scenarios } from "./cases.mjs";
const require = createRequire(import.meta.url);
const { metered, price } = require("../../src/lib/ai-cost.ts");
export const {
  modelIds: models,
  tariff,
} = require("../../src/lib/ai-models.ts");
export const home = join(homedir(), ".inguardy-benchmark-20261218");
export const path = join(home, "ledger.sqlite");
export const limit = 2700000000,
  hard = 3000000000;
export const usd = (n) => (n == null ? null : n / 1e9);
export function bounds(model, cap, count) {
  const rate = tariff(model);
  assert(
    rate &&
      models.includes(model) &&
      Number.isInteger(count) &&
      count > 0 &&
      count <= 1024,
  );
  assert(Number.isInteger(cap) && cap > 0 && cap <= 640);
  // Deliberately reserve the highest short-rate write for all 1024 input
  // tokens, even though we request no extended cache. Reasoning shares output.
  const input = rate.write12 * 1024,
    output = cap * rate.output;
  const premium = Math.ceil((input + output) / 10);
  return {
    input,
    output,
    maxReasoningWithinOutput: output,
    premium,
    tools: 0,
    total: input + output + premium,
  };
}
export function settlement(model, r, cap) {
  const u = metered(r?.usage);
  const valid =
    r?.model === model &&
    (!r.service_tier || r.service_tier === "default") &&
    u &&
    u.input > 0 &&
    u.input <= 1024 &&
    u.output <= cap;
  if (!valid) return null;
  const cost = price(model, u);
  if (cost == null || !Number.isFinite(cost)) return null;
  const nano = Math.round(cost * 1e9);
  return { u, nano };
}
export const pairs = scenarios.flatMap((s) =>
  models.map((model) => ({ s, model, key: s.id + "@" + model })),
);
export function open(file = path, init = false) {
  const db = new DatabaseSync(file, { open: true, allowExtension: false });
  db.exec("PRAGMA synchronous=FULL; PRAGMA busy_timeout=2500");
  if (init)
    db.exec(`CREATE TABLE meta(hash TEXT PRIMARY KEY);
 CREATE TABLE counts(k TEXT PRIMARY KEY,n INTEGER NOT NULL);
 CREATE TABLE calls(k TEXT PRIMARY KEY,hold INTEGER NOT NULL CHECK(hold>0),remaining INTEGER NOT NULL,spent INTEGER CHECK(spent>=0 AND spent<=hold),result TEXT,blind TEXT NOT NULL UNIQUE);
 CREATE UNIQUE INDEX single_inflight ON calls((1)) WHERE result IS NULL;
 CREATE TRIGGER cap BEFORE INSERT ON calls WHEN NEW.hold+COALESCE((SELECT SUM(COALESCE(spent,hold)) FROM calls),0)>2700000000 BEGIN SELECT RAISE(ABORT,'budget');END;`);
  if (init) db.prepare("INSERT INTO meta VALUES(?)").run(contract);
  assert.equal(db.prepare("SELECT hash FROM meta").get().hash, contract);
  return db;
}
export function used(db) {
  return db
    .prepare("SELECT COALESCE(SUM(COALESCE(spent,hold)),0) AS n FROM calls")
    .get().n;
}
export function reserve(db, key, blind) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const pair = pairs.find((p) => p.key === key);
    assert(pair);
    const counted = db.prepare("SELECT n FROM counts WHERE k=?").get(key)?.n;
    const hold = bounds(pair.model, pair.s.cap, counted).total;
    const remaining = limit - used(db) - hold;
    assert(remaining >= 0);
    db.prepare("INSERT INTO calls(k,hold,remaining,blind) VALUES(?,?,?,?)").run(
      key,
      hold,
      remaining,
      blind,
    );
    db.exec("COMMIT");
    return hold;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function finish(db, key, spent, data) {
  assert(spent === null || (Number.isSafeInteger(spent) && spent >= 0));
  const done = db
    .prepare("UPDATE calls SET spent=?,result=? WHERE k=? AND result IS NULL")
    .run(spent, JSON.stringify(data), key);
  assert.equal(done.changes, 1);
}
export function records(db) {
  return db
    .prepare("SELECT calls.*,counts.n FROM calls JOIN counts USING(k)")
    .all()
    .map((row) => ({
      ...row,
      ...pairs.find((x) => x.key === row.k),
      ...JSON.parse(row.result ?? "{}"),
    }));
}
