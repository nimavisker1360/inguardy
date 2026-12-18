import React from "react";
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { source } from "./seed";
import { draw } from "./engine";
import { reportFor } from "./report";
import { DnaReport } from "@/components/dna/Report";
Object.assign(globalThis, { React });
for (const mode of ["new", "organized", "exploring", "discipline"])
  test(mode, () => {
    const f = source(),
      s = draw(f, []);
    const a = Object.fromEntries(
      s.map(({ id, order }) => [
        id,
        f.items.find((x) => x.id === id)!.correct ??
          order[
            id[0] === "D"
              ? mode === "discipline"
                ? 0
                : mode === "exploring"
                  ? 4
                  : 3
              : id[0] === "E" && mode === "discipline"
                ? 2
                : 0
          ],
      ]),
    );
    if (mode !== "new") a[s[0].id] = "over1y";
    const report = reportFor(f, s, a);
    assert.equal(report.title, mode);
    assert.deepEqual(report.strengths, ["R", "T"]);
    if (mode === "discipline")
      assert.deepEqual(report.signals, ["revenge", "fomo"]);
    for (const fa of [true, false]) {
      const html = renderToStaticMarkup(<DnaReport r={report} fa={fa} />);
      assert.equal(html.includes("<polygon"), mode !== "exploring");
      assert(!html.includes("NaN"));
    }
  });
