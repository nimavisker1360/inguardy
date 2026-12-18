"""Compare two router versions against the published responses. No provider or ledger."""
import csv
import json
import subprocess
from collections import Counter
from decimal import Decimal as D
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs"
# Route first. Only the evaluator below can see the saved outputs and grades.
program = """
import { scenarios } from "./scripts/real-benchmark/cases.mjs";
import { replay, plans } from "./scripts/real-benchmark/policy.mjs";
import { createRequire } from "node:module";
const { smartRouter, legacyRouter } = createRequire(import.meta.url)("./src/lib/ai-cost.ts");
const { modelIds } = createRequire(import.meta.url)("./src/lib/ai-models.ts");
function decide(s, hint, version) {
  const { task, feature, selected, decision, floor, score, reason } =
    replay(s, plans.at(-1), hint, version);
  return { task, feature, selected, decision, floor, score, reason };
}
console.log(JSON.stringify([modelIds, ...[legacyRouter, smartRouter].map(version => ({
  version, rows: scenarios.map(s => ({
    id: s.id, question: s.question, hinted: decide(s, true, version),
    plain: decide(s, false, version)
  }))
}))]));
"""
models, old, new = json.loads(subprocess.check_output([
    "node", "--import", "./scripts/router-offline.mjs", "--import", "tsx",
    "--input-type=module", "-e", program,
], cwd=ROOT))
with (DOCS / "ai-real-benchmark-results.csv").open(encoding="utf-8-sig", newline="") as f:
    rows = list(csv.DictReader(f))
assert len(rows) == 90
by_key = {(int(r["scenario"]), r["returnedModel"]): r for r in rows}
assert len(by_key) == 90
for r in rows:
    assert r["response"] and r["returnedModel"] == r["requestedModel"]
    assert r["responseStatus"] == "completed"
    assert (r["qualified"] == "true") == (
        r["critical"] == "false" and D(r["quality"]) >= D(r["minQuality"])
    )
assert len(old["rows"]) == len(new["rows"]) == 30
for before, after in zip(old["rows"], new["rows"]):
    i = before["id"]
    group = [r for (key, _), r in by_key.items() if key == i]
    assert len(group) == 3 and i == after["id"]
    assert all(r["question"] == before["question"] == after["question"] for r in group)
    cheapest = min((r for r in group if r["qualified"] == "true"), key=lambda r: D(r["usageUSD"]))
    # Independent lower bound using the original, pre-optimization quality floor.
    floor = before["hinted"]["floor"]
    constrained = min((r for r in group if r["qualified"] == "true"
                       and models.index(r["returnedModel"]) + 1 >= floor),
                      key=lambda r: D(r["usageUSD"]))
    for r in group:
        assert r["router"] == before["hinted"]["selected"]
        assert r["routeDecision"] == before["hinted"]["decision"] == after["hinted"]["decision"]
        assert r["unhinted"] == before["plain"]["selected"]
        assert r["economic"] == cheapest["returnedModel"]
    for route in (before, after):
        del route["question"]
        if route["hinted"]["decision"] == "allowed":
            route["cheapestAtOriginalFloor"] = constrained["returnedModel"]
            route["minimumUSD"] = float(constrained["usageUSD"])
        for mode in ("hinted", "plain"):
            d = route[mode]
            if d["decision"] == "allowed" and d["selected"] != "LOCAL":
                r = by_key[i, d["selected"]]
                d.update(quality=float(r["quality"]), costUSD=float(r["usageUSD"]),
                         qualified=r["qualified"] == "true", critical=r["critical"] == "true",
                         economic=d["selected"] == cheapest["returnedModel"])


def summarize(routes, mode):
    all_routes = [x[mode] for x in routes]
    paid = [x for x in all_routes if "costUSD" in x]
    cost = sum(D(str(x["costUSD"])) for x in paid)
    return dict(paid=len(paid), blocked=sum(x["decision"] != "allowed" for x in all_routes),
                local=sum(x["selected"] == "LOCAL" for x in all_routes),
                models=Counter(x["selected"] for x in paid),
                quality=round(mean(x["quality"] for x in paid), 4),
                totalUSD=float(cost), per10000USD=round(float(cost * 10000 / len(paid)), 4),
                critical=sum(x["critical"] for x in paid), qualified=sum(x["qualified"] for x in paid),
                economic=sum(x["economic"] for x in paid))


for policy in (old, new):
    routes = policy["rows"]
    policy["mismatches"] = [x["id"] for x in routes if x["hinted"]["selected"] != x["plain"]["selected"]]
    policy["allowedMismatches"] = [x["id"] for x in routes if x["id"] in policy["mismatches"]
                                   and x["hinted"]["decision"] == "allowed"]
    policy["minimumUSD"] = round(sum(x.get("minimumUSD", 0) for x in routes), 9)
    policy["summary"] = {mode: summarize(routes, mode) for mode in ("hinted", "plain")}
    print(policy["version"], policy["mismatches"], policy["summary"])
for mode in ("hinted", "plain"):
    stats = new["summary"][mode]
    assert stats["paid"] == stats["qualified"] == old["summary"]["hinted"]["paid"]
    assert stats["critical"] == 0
    assert stats["totalUSD"] < old["summary"]["hinted"]["totalUSD"]
    assert stats["quality"] >= old["summary"]["hinted"]["quality"]
assert len(new["mismatches"]) < len(old["mismatches"])
assert new["summary"]["hinted"]["totalUSD"] == new["minimumUSD"]
(DOCS / "ai-router-phase1.json").write_text(
    json.dumps([old, new], ensure_ascii=False, indent=2) + "\n", encoding="utf8"
)
