"""Offline only. Fixed policies never receive scores, answers, labels or reference choices."""
import csv
import hashlib
import json
import math
import subprocess
from collections import Counter
from decimal import Decimal as D
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[2]
DOC = ROOT / "docs"
INPUT = DOC / "ai-real-benchmark-results.csv"


def node(*args, payload=None):
    result = subprocess.run(
        ["node", "--import", "./scripts/router-offline.mjs", "--import", "tsx", *args],
        cwd=ROOT, input=None if payload is None else json.dumps(payload).encode(),
        stdout=subprocess.PIPE, check=True)
    return json.loads(result.stdout)


def write_csv(filename, rows):
    with (DOC / filename).open("w", newline="", encoding="utf-8-sig") as out:
        writer = csv.DictWriter(out, list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


program = "scripts/real-benchmark/phase4-replay.mjs"
replay = node(program)
synthetic = node("scripts/real-benchmark/phase4-synthetic.mjs")
models = replay["modelIds"]
names = ["Always Luna", "Always Sol", "Always Astra", "Previous Smart Router",
         "Optimized Smart Router", "Cheapest Qualified Model Reference"]
tasks = {s["id"]: s for s in replay["rows"]}
with INPUT.open(encoding="utf-8-sig", newline="") as f:
    rows = list(csv.DictReader(f))
pairs = {(int(r["scenario"]), r["returnedModel"]): r for r in rows}
assert len(rows) == len(pairs) == 90 and len(tasks) == 30
prices = json.loads((DOC / "ai-benchmark-budget-report.json").read_text())["ratesNanoUSDPerToken"]
checks = node(program, "--validate", payload=[r["response"].removeprefix("'") for r in rows])
exceptions = []
for r, check in zip(rows, checks, strict=True):
    i, m = int(r["scenario"]), r["returnedModel"]
    s = tasks[i]
    assert m in models and m == r["requestedModel"] and r["response"].strip()
    assert r["apiHTTP"] == "200" and r["responseStatus"] == "completed" and r["review"] == "BLIND RUBRIC"
    assert r["question"] == s["question"] and json.loads(r["inputFacts"]) == s["data"]
    assert r["category"] == s["category"] and r["task"] == s["task"]
    assert r["router"] == s["previous"]["selected"] and r["routeDecision"] == s["previous"]["decision"]
    assert r["qualified"] == str(r["critical"] == "false" and D(r["quality"]) >= D(r["minQuality"])).lower()
    assert all(int(r[k]) == 0 for k in ("cached","write12","write30","otherBillableTokens"))
    assert sum(int(r[k]) * prices[m][k] for k in ("input","output")) == D(r["usageUSD"]) * 10**9
    if r["accuracy"] != "N/A":
        correct = r["firstLine"] != "NA" and abs(D(r["firstLine"].removeprefix("'")) - D(r["expected"])) < D(".005")
        assert correct == (r["accuracy"] == "100")
    flags = [k for k in ("numericOmission", "falsePrecision", "critical", "hallucination") if r[k] == "true"]
    if r["headerOK"] != "true":
        flags.append("invalidHeader")
    if r["qualified"] == "false":
        flags.append("unqualified")
    if flags:
        exceptions.append(dict(id=i, model=m, flags=flags, quality=float(r["quality"]), reason=r["failureReason"]))
    r["guard"] = check
assert sum(D(r["usageUSD"]) for r in rows) == D("0.1716409")


def cost(i, m):
    return D(pairs[i, m]["usageUSD"])


def cheapest(i):
    eligible = [m for m in models if pairs[i, m]["qualified"] == "true"]
    return min(eligible, key=lambda m: cost(i, m)) if eligible else None


def pct(n, d):
    return round(n * 100 / d, 6) if d else None


def stats(ids, choose):
    selected = [pairs[i, choose(i)] for i in ids]
    latency = sorted(int(r["latencyMs"]) for r in selected)
    num = [r for r in selected if r["accuracy"] != "N/A"]
    n = len(selected)
    total = sum(D(r["usageUSD"]) for r in selected)
    counts = Counter(r["returnedModel"] for r in selected)
    economic = sum(choose(i) == cheapest(i) for i in ids)
    exact = sum(r["accuracy"] == "100" for r in num)
    hallucinations = sum(r["hallucination"] == "true" for r in selected)
    # Each scenario is a fresh independent successful delivery opportunity.
    # Old numeric output is not a journal payload. Report that stress test separately.
    return dict(requests=n, quality=round(float(mean(D(r["quality"]) for r in selected)), 6),
                numericalAccuracyPct=pct(exact,len(num)), numericCorrect=exact, numericN=len(num),
                criticalErrors=sum(r["critical"] == "true" for r in selected),
                hallucinationPct=pct(hallucinations,n), hallucinations=hallucinations,
                totalUSD=float(total), per1000USD=round(float(total*1000/n),7),
                per10000USD=round(float(total*10000/n),7), meanMs=round(mean(latency),3),
                p95Ms=latency[math.ceil(n*.95)-1], luna=counts[models[0]], sol=counts[models[1]],
                astra=counts[models[2]], lunaPct=pct(counts[models[0]],n),
                solPct=pct(counts[models[1]],n), astraPct=pct(counts[models[2]],n),
                economicAccuracyPct=pct(economic,n), economicMatches=economic,
                simulatedCreditsIfDelivered=sum(int(r["currentCredits"]) for r in selected),
                actualCustomerCredits=0, qualified=sum(r["qualified"]=="true" for r in selected),
                journalStressRejected=sum(bool(r["guard"]["journal"] or r["guard"]["claims"]) for r in selected),
                simulatedCreditsAfterJournalStress=sum(int(r["currentCredits"]) for r in selected
                                                       if not any(r["guard"].values())))


common = [i for i,s in tasks.items() if all(s[k]["decision"] == "allowed" and
          s[k]["selected"] in models for k in ("previous","optimized")) and cheapest(i)]
guarded = [i for i in common if not tasks[i]["local"]]
pickers = [lambda i,m=m: m for m in models] + [
    lambda i: tasks[i]["previous"]["selected"], lambda i: tasks[i]["optimized"]["selected"], cheapest]
for i, s in tasks.items():
    assert all(pairs[i,m]["economic"] == cheapest(i) for m in models)
    s.pop("data")
    s["economic"] = cheapest(i)
    s["responses"] = {m:dict(quality=float(pairs[i,m]["quality"]),usd=float(cost(i,m)),
                              latencyMs=int(pairs[i,m]["latencyMs"]),validation=pairs[i,m]["guard"],
                              qualified=pairs[i,m]["qualified"]=="true") for m in models}
    s["disposition"] = "blocked" if i not in common else "clarification" if s["local"] else "model"
    if i in common:
        for k in ("optimized","previous"):
            assert s[k]["requiredCredits"] == int(pairs[i,s[k]["selected"]]["currentCredits"])
comparison = []
for cohort, ids in (("matched",common),("guarded_model_only",guarded),("archive_targets_only",list(tasks))):
    for name, choose in zip(names,pickers):
        record = dict(cohort=cohort,method=name,**stats(ids,choose))
        if cohort == "archive_targets_only":
            record["simulatedCreditsIfDelivered"] = record["simulatedCreditsAfterJournalStress"] = None
        comparison.append(record)
write_csv("ai-router-before-after.csv",comparison)

# Leave each entire task out. The extra empirical selector fits one model
# per historical difficulty category, excluding every row of the held-out task.
# The submitted routers themselves are frozen and already exposed to this corpus.
def cross_validate(ids):
    folds, oof = [], {}
    for task in sorted({tasks[i]["task"] for i in ids}):
        test = [i for i in ids if tasks[i]["task"] == task]
        train = sorted(set(ids)-set(test))
        assert not ({tasks[i]["task"] for i in train} & {tasks[i]["task"] for i in test})
        selected = {}
        for category in sorted({tasks[i]["category"] for i in test}):
            fit = [i for i in train if tasks[i]["category"] == category] or train
            # Choose lowest observed failure count, then lowest mean usage price.
            selected[category] = min(models, key=lambda m: (
                sum(pairs[i,m]["qualified"] != "true" for i in fit), mean(cost(i,m) for i in fit)))
        for i in test:
            assert i not in oof
            oof[i] = selected[tasks[i]["category"]]
        folds.append(dict(task=task,train=train,test=test,fitChoice=selected,
                          empiricalOOF=stats(test,oof.get),
                          previous=stats(test,pickers[3]), optimized=stats(test,pickers[4])))
    assert set(oof)==set(ids)
    return dict(method="leave-one-task-out",folds=folds,empiricalOOF=stats(ids,oof.get),
                macroByTask={key:{metric:round(mean(f[key][metric] for f in folds),6)
                                 for metric in ("quality","per10000USD","economicAccuracyPct")}
                             for key in ("previous","optimized","empiricalOOF")},
                independentRealHoldout=False)


with (DOC / "ai-access-phase3.csv").open(encoding="utf-8-sig",newline="") as f:
    access = list(csv.DictReader(f))
assert len(access)==len({(r["Feature"],r["Subscription"]) for r in access})==645
features = sorted({r["Feature"] for r in access})
assert len(features)==43 and len({r["Subscription"] for r in access})==15
assert all(r["Allowed"]=="YES" or (r["Blocked Reason"] and r["Credit Cost"]=="0") for r in access)
for r in access:
    related=[i for i in tasks if tasks[i]["task"]==r["Feature"]]
    r.update(archiveScenarios="|".join(map(str,related)),archiveResponses=3*len(related),
             matchedModelOnlyCount=sum(i in guarded for i in related))
write_csv("ai-router-access-matrix.csv",access)
summary = [dict(feature=k,archiveN=3*sum(s["task"]==k for s in tasks.values()),
                allowedProfiles=sum(r["Feature"]==k and r["Allowed"]=="YES" for r in access),
                coach=next(r["Allowed"] for r in access if r["Feature"]==k and r["Subscription"]=="Coach 365 Days"),
                full=next(r["Allowed"] for r in access if r["Feature"]==k and r["Subscription"]=="Full Path 365 Days"))
           for k in features]
target = comparison[4]
report = dict(source=INPUT.name, sha256=hashlib.sha256(INPUT.read_bytes().replace(b"\r\n",b"\n")).hexdigest(),
              hashNormalization="LF",archiveN=len(rows),archiveUSD=0.1716409,
              newProviderRequests=0,actualCustomerCredits=0, independentModelResponses=0,
              policies=[replay["legacyRouter"],replay["smartRouter"]],models=models,comparison=comparison,
              cohorts=dict(matched=common,guarded_model_only=guarded,archive_targets_only=list(tasks)),
              access=summary,blocked=[i for i in tasks if i not in common],
              local=[i for i in tasks if tasks[i]["local"]],incompleteTransport=[],exceptions=exceptions,
              scenarios=list(tasks.values()),crossValidation=cross_validate(common),
              unhinted=stats(common,lambda i:tasks[i]["plain"]["selected"]) if all(
                  tasks[i]["plain"]["decision"]=="allowed" and tasks[i]["plain"]["selected"] in models for i in common) else None,
              synthetic=synthetic,
              targetCohort="matched",targets=dict(quality97=target["quality"]>=97,
              criticalZero=target["criticalErrors"]==0,per10000AtMost10=target["per10000USD"]<=10,
              economicAtLeast80=target["economicAccuracyPct"]>=80),
              creditAudit="Duplicate charges are measured separately in the disposable DB regression suite. No user ledger in CSV.",
              conventions=dict(numerical="exact numeric first line within 0.005, exclude NA targets",
              timing="stored ms, nearest-rank P95",cost="usageUSD per original response, no retries",
              economic="minimum usageUSD among archived qualified answers, no tier floor",
              credits="conditional one delivery per comparable request, independent fresh balance",
              journalStress="strict qualitative journal mode without reference lines, not the historical numeric contract",
              sample="Retrospective only. The fixed policies have already seen these tasks."))
(DOC/"ai-router-quality-report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
for x in comparison[:6]:
    print(x["method"],x["quality"],x["per10000USD"],x["economicAccuracyPct"])
from phase4_views import render
render(DOC,report)
