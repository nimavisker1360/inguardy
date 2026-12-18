import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import assert from "node:assert/strict";
import { source } from "./seed";
import { coverage } from "./validate";
import { Candles } from "@/components/dna/Candles";
import { present } from "./model";
Object.assign(globalThis, { React });
const form = source();
test("45 bilingual items and 15 equal slots", () => {
  assert.equal(form.items.length, 45);
  assert.deepEqual(Object.values(coverage(form)), Array(15).fill(3));
  assert.equal(form.items.filter((q) => q.correct).length, 24);
  assert.equal(form.items.filter((q) => q.points).length, 12);
  for (const q of form.items)
    assert.doesNotMatch(
      JSON.stringify(
        present(
          q,
          q.options.map((o) => o.id),
        ),
      ),
      /"(correct|reason|points|tag|lesson)":/,
    );
});
for (const q of form.items.filter((q) => q.chart))
  test(q.id + " OHLC, independent calculation and preview", () => {
    const { bars, lines } = q.chart!;
    assert.match(
      renderToStaticMarkup(<Candles chart={q.chart!} fa={false} />),
      /<svg/,
    );
    for (const [i, b] of bars.entries()) {
      assert(b.h >= Math.max(b.o, b.c) && b.l <= Math.min(b.o, b.c));
      if (i) assert.equal(b.o, bars[i - 1].c);
      if (b.mark === "H")
        assert(b.h > bars[i - 1].h && b.h > (bars[i + 1]?.h ?? 0));
      if (b.mark === "L")
        assert(b.l < bars[i - 1].l && b.l < (bars[i + 1]?.l ?? Infinity));
    }
    const h = bars.filter((b) => b.mark === "H").map((b) => b.h),
      l = bars.filter((b) => b.mark === "L").map((b) => b.l);
    const abc = bars.slice(-3),
      [a, b, c] = abc,
      v = lines[0]?.value;
    if (+q.id.slice(1) >= 7)
      assert.equal(abc.map((b) => b.label).join(""), "ABC");
    const equal = (xs: number[]) =>
      xs
        .flatMap((x, i) =>
          xs.map((y, j) =>
            i < j && Math.abs(x - y) <= 0.1
              ? "ABC"[i] + " and " + "ABC"[j]
              : "",
          ),
        )
        .find(Boolean);
    const answers: Record<string, () => unknown> = {
      T01: () => h[1] > h[0] && l[1] > l[0] && "Higher highs and higher lows",
      T02: () => h[1] < h[0] && l[1] < l[0] && "Lower highs and lower lows",
      T03: () => String(h.find((p) => p > 90 && p < 110)),
      T04: () => equal(h),
      T05: () => equal(l),
      T06: () => lines.find((x) => x.value === Math.max(...h))?.label,
      T07: () => abc.find((x) => x.c > v)?.label,
      T08: () => abc.find((x) => x.l < v && x.c > v)?.label,
      T09: () => [b, c].find((x) => x.l === v && x.c > v)?.label,
      T10: () => c.l > a.h && a.h + " to " + c.l,
      T11: () =>
        abc
          .slice(
            0,
            abc.findIndex((x) => x.c > v),
          )
          .reverse()
          .find((x) => x.c < x.o)?.label,
      T12: () => abc.find((x) => x.h > v && x.c < v)?.label,
    };
    assert(
      q.options.find((o) => o.id === q.correct)?.text.en === answers[q.id](),
    );
  });
