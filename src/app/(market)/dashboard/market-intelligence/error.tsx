"use client";

import { Empty, Panel, control } from "@/components/market-intelligence/shared";

export default function MarketError({ reset }: { reset: () => void }) {
  return <div className="market-workspace"><Panel><Empty title="Market Intelligence could not load">
    <button type="button" className={control + " mt-3"} onClick={reset}>Try again</button>
  </Empty></Panel></div>;
}
