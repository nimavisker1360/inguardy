import test from "node:test";
import assert from "node:assert/strict";
import { directionName, distanceLabel, languageName } from "./blueprint";
import { templateChoices, templateOrigin } from "../checklists/choices";
test("The library replaces the original default only in new choices", () => {
  const base = { title: "Psychology Checklist", userId: null, id: "old" };
  const personal = { ...base, id: "mine", userId: "user" };
  const system = { ...base, id: "system", libraryKey: "psychology" };
  const items = [base, personal, system];
  assert.deepEqual(templateChoices(items), [personal, system]);
  assert.deepEqual(templateChoices(items, ["old"]), [base, personal]);
  assert.deepEqual(templateChoices([base]), [base]);
  assert.equal(templateOrigin(system), "System Template");
  assert.equal(templateOrigin(personal), "My Template");
});
test("AI labels keep instrument precision and distinguish financial units", () => {
  assert.equal(distanceLabel({ value: 3, unit: "price" }), "3.00 Price Distance");
  assert.equal(distanceLabel({ value: 0.00001, unit: "price" }), "0.00001 Price Distance");
  assert.equal(distanceLabel({ value: 2, unit: "R" }), "2R");
  assert.equal(distanceLabel({ value: 1, unit: "pip" }), "1 Pip");
  assert.equal(distanceLabel({ value: 2, unit: "percent" }), "2%");
  assert.equal(distanceLabel({ value: 5, unit: "tick" }), "5 Ticks");
  assert.equal(distanceLabel({ value: 3, unit: "point" }), "3 Points");
  assert.equal(distanceLabel({ value: 2, unit: "atr", indicator: "atr14" }), "2 × ATR (atr14)");
  assert.equal(directionName("BUY_ONLY"), "Buy Only");
  assert.equal(directionName("SELL_ONLY"), "Sell Only");
  assert.equal(languageName("fa-IR"), "فارسی");
});
