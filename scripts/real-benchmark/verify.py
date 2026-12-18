"""Audit published CSV and JSON files offline, without credentials or a private ledger."""
import csv
import json
from collections import Counter
from decimal import Decimal as D
from pathlib import Path
from statistics import mean


DOCS = Path(__file__).resolve().parents[2] / "docs"


def table(name):
    with (DOCS / f"ai-{name}.csv").open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    assert all(None not in row and None not in row.values() for row in rows)
    return rows


def report(name):
    return json.loads((DOCS / f"ai-{name}.json").read_text("utf8"), parse_float=D)


def close(a, b):
    assert abs(D(a) - D(b)) <= D("0.00000001"), (a, b)


results = table("real-benchmark-results")
budget = report("benchmark-budget-report")
policy = report("router-recommendations")
prices = budget["ratesNanoUSDPerToken"]
assert len(results) == len(budget["reservations"]) == 90
assert Counter(r["requestedModel"] for r in results) == {m: 30 for m in prices}
assert Counter(r["language"] for r in results) == dict(fa=36, en=24, tr=6, ar=6, es=6, ru=6, zh=6)
assert len({r["blindLabel"] for r in results}) == 90
pairs = {(int(r["scenario"]), r["requestedModel"]): r for r in results}
assert len(pairs) == 90
balance = D("2.7")
for b in budget["reservations"]:
    m = b["model"]
    r = pairs[b["scenario"], m]
    assert r["apiHTTP"] == "200" and r["responseStatus"] == "completed"
    assert r["returnedModel"] == m and r["response"] and r["evidence"]
    assert int(r["reasoningIncluded"]) <= int(r["output"]) <= b["cap"]
    assert int(r["cached"]) == int(r["write12"]) == int(r["write30"]) == 0
    cost = sum(int(r[k]) * prices[m][k] for k in ("input", "output")) / D(10**9)
    assert cost == D(r["usageUSD"]) == b["usageUSD"] <= b["reservedUSD"] <= balance
    assert balance - b["reservedUSD"] == b["availableAfterReservationUSD"]
    balance -= cost
    points = sum(D(v) for k, v in r.items() if k.endswith("Points")
                 and k not in ("numericPoints", "blindPoints") and v != "N/A")
    assert points == D(r["blindPoints"])
    maximum = D(r["blindMax"]) + (0 if r["numericPoints"] == "N/A" else 25)
    points += 0 if r["numericPoints"] == "N/A" else D(r["numericPoints"])
    assert abs(100 * points / maximum - D(r["quality"])) <= D("0.005")
    if r["critical"] == "true":
        assert r["qualified"] == "false"
    if r["expected"] != "NA":
        assert (r["accuracy"] == "100") == (r["firstLine"] != "NA" and
                abs(D(r["firstLine"].removeprefix("'")) - D(r["expected"])) < D("0.005"))
    else:
        assert r["accuracy"] == "N/A"
assert balance == budget["operationalRemaining"]
assert D("2.70") - balance == budget["usageUSD"] == D("0.1716409")
assert len(policy["features"]) == len({x["task"] for x in policy["features"]}) == 43
assert policy["activation"] is False
for item in policy["features"]:
    if item["evidence"]:
        assert item["primary"] == item["taskQualified"][0]
        for test in item["evidence"]:
            assert item["primary"] in test["passing"]
assert len(policy["routeRows"]) == 30
for route in policy["routeRows"]:
    group = [pairs[route["id"], m] for m in prices]
    assert len({(r["question"], r["inputFacts"], r["maxOutput"]) for r in group}) == 1
    best = min((r for r in group if r["qualified"] == "true"), key=lambda r: D(r["usageUSD"]))
    assert route["economic"] == best["requestedModel"]
for x in table("model-quality-comparison"):
    if x["scope"] not in ("all", "matched"):
        continue
    sample = [r for r in results if (x["scope"] == "all" or r["routeDecision"] == "allowed")
              and r["requestedModel"] == (r["router"] if x["policy"] == "Smart" else x["policy"])]
    assert len(sample) == int(x["requests"])
    close(sum(D(r["usageUSD"]) for r in sample), x["totalUSD"])
    close(mean(D(r["quality"]) for r in sample), x["quality"])
    close(mean(D(r["latencyMs"]) for r in sample), x["meanMs"])
finance = table("subscription-profitability")
assert len(finance) == len({tuple(r[k] for k in ("plan", "policy", "tariffMode",
                                               "users", "utilizationPct")) for r in finance}) == 1800
for f in finance:
    daily = D(f["dailyAIUSD"])
    for days, field in [(30, "monthlyAIUSD"), (365, "annualAIUSD"),
                        (int(f["days"]), "termAIUSD")]:
        assert abs(daily * days - D(f[field])) < D("0.000001")
    assert D(f["creditsPerUserDay"]) <= D(f["creditLimitDay"])
    close(D(f["termRevenueUSD"]) - D(f["termAIUSD"]), f["termAfterAIUSD"])
    if f["status"] == "BLOCKED_CREDIT_LIMIT":
        assert daily == 0 and not f["breakEvenCreditsPerUserDay"]
    else:
        assert daily > 0 and D(f["creditsPerRequest"]) >= 1
        assert abs(D(f["expectedRequestsPerDay"]) * D(f["creditsPerRequest"])
                   - D(f["creditsPerUserDay"]) * int(f["users"])) < D("0.0001")
print("PASS: 90 metered responses, 30 routes, 43 task policies, 1800 projections")
