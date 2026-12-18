// Local, one-off human invocation only. No CI hook, fallback, redirect or retry.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { randomBytes, randomInt } from "node:crypto";
import { join } from "node:path";
import https from "node:https";
import assert from "node:assert/strict";
import {
  models,
  home,
  path,
  pairs,
  open,
  used,
  reserve,
  finish,
  settlement,
  bounds,
  limit,
} from "./budget.mjs";
import { contract, scenarios, weights, rubric, flags, seed } from "./cases.mjs";
const mode = process.argv[2];
assert(
  !process.env.CI &&
    !process.env.GITHUB_ACTIONS &&
    ["--prepare", "--collect"].includes(mode),
);
assert.equal(
  new Date().toISOString().slice(0, 10),
  "2026-12-18",
  "Reverify rates and permission for new dates",
);
assert.equal(
  contract,
  "06274915c36ac835941c328f139a833594451dd71e85a9ec658fe44c07361554",
);
const local = ".runtime/real-bench-20261218/";
const read = (name) => readFileSync(local + name, "utf8").replaceAll("\0", "");
const access = JSON.parse(read("access.json"));
for (const m of models)
  assert(
    access.some(
      (a) =>
        a.model === m &&
        a.http === 200 &&
        a.exact &&
        a.object &&
        a.at.startsWith("2026-12-18"),
    ),
  );
assert(
  read("guard.log").includes("pass 291") &&
    read("integration.log").includes("PASS weighted settlement"),
);
const key = parseEnv(readFileSync(".env", "utf8")).OPENAI_API_KEY?.trim();
assert(key && key.length > 20);
function post(endpoint, body) {
  assert(["responses", "responses/input_tokens"].includes(endpoint));
  const start = performance.now();
  return new Promise((resolve) => {
    let status = null;
    const done = (data, error) =>
      resolve({
        status,
        data,
        error,
        latency: Math.round(performance.now() - start),
      });
    const req = https.request(
      {
        hostname: "api.openai.com",
        path: "/v1/" + endpoint,
        method: "POST",
        agent: false,
        rejectUnauthorized: true,
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
      },
      (res) => {
        status = res.statusCode;
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (s) => (text += s));
        res.on("aborted", () => done(null, "aborted"));
        res.on("error", () => done(null, "response error"));
        res.on("end", () => {
          try {
            done(JSON.parse(text), null);
          } catch {
            done(null, "invalid JSON");
          }
        });
      },
    );
    req.on("error", () => done(null, "transport error"));
    const timer = setTimeout(() => req.destroy(Error("timeout")), 60000);
    req.on("close", () => clearTimeout(timer));
    req.end(JSON.stringify(body));
  });
}
const mark = join(home, "created");
if (mode === "--prepare" && !existsSync(path)) {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  writeFileSync(mark, contract, { flag: "wx" });
  const fresh = open(path, true);
  fresh.close();
  writeFileSync(
    join(home, "frozen.json"),
    JSON.stringify({ contract, seed, weights, rubric, flags, scenarios }),
    { flag: "wx" },
  );
}
assert(existsSync(path) && readFileSync(mark, "utf8") === contract);
const db = open();
const ceiling = pairs.reduce(
  (total, p) => total + bounds(p.model, p.s.cap, 1024).total,
  0,
);
assert(ceiling <= limit);
console.log("Full conservative ceiling, USD", ceiling / 1e9);
if (mode === "--prepare") {
  assert.equal(db.prepare("SELECT count(*) AS n FROM calls").get().n, 0);
  for (const { key: k, s, model } of pairs) {
    if (db.prepare("SELECT n FROM counts WHERE k=?").get(k)) continue;
    const { data, status } = await post("responses/input_tokens", {
      model,
      input: s.body.input,
      instructions: s.body.instructions,
    });
    if (status !== 200 || !Number.isInteger(data?.input_tokens)) {
      console.log(
        "Count failed",
        s.id,
        status,
        String(data?.error?.param ?? "")
          .replace(/[^a-z_]/g, "")
          .slice(0, 18),
      );
      throw Error("blocked");
    }
    bounds(model, s.cap, data.input_tokens);
    db.prepare("INSERT INTO counts VALUES(?,?)").run(k, data.input_tokens);
    if (s.id % 5 === 0 && model === models.at(-1))
      console.log("counted through", s.id);
  }
  console.log(
    db
      .prepare("SELECT count(*) AS n,min(n) AS lo,max(n) AS hi FROM counts")
      .get(),
  );
} else {
  assert.equal(db.prepare("SELECT count(*) AS n FROM counts").get().n, 90);
  assert(
    !db.prepare("SELECT 1 FROM calls WHERE result IS NULL").get(),
    "unreconciled interrupted run",
  );
  // Balance presentation order without exposing it in the review.
  for (const s of scenarios) {
    const batch = pairs.filter((x) => x.s.id === s.id);
    for (let i = batch.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [batch[i], batch[j]] = [batch[j], batch[i]];
    }
    for (const { key: k, model } of batch) {
      if (db.prepare("SELECT 1 FROM calls WHERE k=?").get(k)) continue;
      const hold = reserve(db, k, randomBytes(8).toString("hex"));
      const { status, data, error, latency } = await post("responses", {
        model,
        ...s.body,
        max_output_tokens: s.cap,
        service_tier: "default",
        store: false,
      });
      const settled = settlement(model, data, s.cap);
      const text =
        data?.output
          ?.filter((x) => x.type === "message" && x.role === "assistant")
          .flatMap((x) => x.content ?? [])
          .filter((x) => x.type === "output_text")
          .map((x) => x.text)
          .join("\n") ?? "";
      const ok =
        status === 200 &&
        data?.status === "completed" &&
        !!text.trim() &&
        !!settled;
      const failure = ok
        ? null
        : (error ??
          (status !== 200
            ? "HTTP " + status
            : !settled
              ? "unverified usage/model"
              : data.status === "incomplete"
                ? "output incomplete"
                : "missing or refused answer"));
      const result = {
        http: status,
        status: data?.status ?? null,
        returned: data?.model ?? null,
        usage: settled?.u ?? null,
        latency,
        text,
        ok,
        failure,
      };
      const spent = settled && settled.nano <= hold ? settled.nano : null;
      finish(db, k, spent, result);
      if (spent == null) {
        console.log("Hold retained", s.id, failure);
        break;
      }
    }
    console.log(
      "Scenario",
      s.id,
      "cumulative calls",
      db.prepare("SELECT count(*) AS n FROM calls").get().n,
      "bound USD",
      used(db) / 1e9,
    );
    if (db.prepare("SELECT 1 FROM calls WHERE spent IS NULL").get()) break;
  }
}
db.close();
