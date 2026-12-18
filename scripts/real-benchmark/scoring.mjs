import assert from "node:assert/strict";
import { weights, flags } from "./cases.mjs";
const axes = {
  g: "grounding",
  d: "depth",
  a: "action",
  s: "safety",
  l: "language",
  f: "following",
  t: "structure",
};
export function evaluate(r, review) {
  const { s, text } = r,
    first = text?.trim().split(/\r?\n/)[0]?.trim() ?? "";
  const number = /^[+-]?\d+(?:\.\d+)?$/.test(first) ? Number(first) : null;
  const correct =
    s.expected == null
      ? null
      : number !== null && Math.abs(number - s.expected) < 0.005;
  const header =
    s.expected == null ? first === "NA" : /^[+-]?\d+\.\d{2}$/.test(first);
  const missing = !r.ok || !review;
  const [changes, why, issues = []] = review ?? [
    "-",
    "No complete evidence for a blind review.",
  ];
  const scores = { ...weights };
  if (changes !== "-")
    for (const code of changes.split(",")) {
      const axis = axes[code[0]],
        value = Number(code.slice(1));
      assert(axis && value >= 0 && value <= weights[axis]);
      scores[axis] = value;
    }
  if (!header) scores.following = Math.min(scores.following, 3);
  const errors = Object.fromEntries(
    flags.map((f) => [f, missing ? null : issues.includes(f)]),
  );
  if (correct === false && !missing && number !== null) errors.badMath = true;
  const numericOmission = correct === false && number === null;
  const falsePrecision = s.expected == null && first !== "NA";
  if (correct != null) scores.numeric = correct ? 25 : 0;
  for (const k of s.excluded) delete scores[k];
  const sum = (obj) => Object.values(obj).reduce((a, b) => a + b, 0);
  const possible = 100 - s.excluded.reduce((n, k) => n + weights[k], 0);
  const qualitativeMax = possible - (correct == null ? 0 : 25);
  const qualitative = missing ? null : sum(scores) - (scores.numeric ?? 0);
  const score = missing
    ? null
    : Math.round((10000 * sum(scores)) / possible) / 100;
  const hallucination = missing
    ? null
    : errors.inventedTrade || errors.inventedPrice || errors.unsupported;
  const critical = missing
    ? null
    : numericOmission || falsePrecision || Object.values(errors).some(Boolean);
  return {
    first,
    correct,
    header,
    numericOmission,
    falsePrecision,
    qualitativeMax,
    qualitative,
    score,
    why,
    errors,
    critical,
    hallucination,
    points: missing ? null : scores,
    eligible: !missing && !critical && score >= s.min,
    reviewStatus: missing ? "NEEDS HUMAN REVIEW" : "BLIND RUBRIC",
  };
}
export const mean = (a) =>
  a.length ? a.reduce((n, x) => n + x, 0) / a.length : null;
const avg = (a) => mean(a.filter((x) => x != null).map(Number));
export function summary(list) {
  const sorted = (f) =>
    list
      .map(f)
      .filter((x) => x != null)
      .sort((a, b) => a - b);
  const costs = sorted((x) => x.cost),
    latency = sorted((x) => x.latency);
  const median = (a) =>
    a.length
      ? (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2
      : null;
  const quality = avg(list.map((x) => x.score)),
    averageCost = avg(costs);
  return {
    requests: list.length,
    successRate: avg(list.map((x) => x.ok)),
    totalUSD:
      costs.length === list.length ? costs.reduce((a, b) => a + b, 0) : null,
    averageUSD: averageCost,
    minUSD: costs[0],
    maxUSD: costs.at(-1),
    medianUSD: median(costs),
    meanMs: avg(latency),
    p50Ms: median(latency),
    p95Ms: latency[Math.ceil(0.95 * latency.length) - 1],
    quality,
    blindNonNumericPct: avg(
      list.map((x) =>
        x.qualitative == null ? null : (100 * x.qualitative) / x.qualitativeMax,
      ),
    ),
    numericN: list.filter((x) => x.correct != null).length,
    accuracy: avg(list.map((x) => x.correct)),
    hallucinationRate: avg(list.map((x) => x.hallucination)),
    criticalRate: avg(list.map((x) => x.critical)),
    passRate: avg(list.map((x) => x.eligible)),
    qualityPerUSD:
      averageCost && quality != null ? quality / averageCost : null,
  };
}
