// Do not coerce missing samples into observed breakevens.
export function averageRR(samples: Array<number | null | undefined>) {
  const values = samples.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return values.length ? values.reduce((sum, x) => sum + x, 0) / values.length : null;
}

export function displayRR(raw: string | number | null | undefined) {
  if (raw == null || String(raw).trim() === "" || !Number.isFinite(Number(raw)))
    return "Insufficient Data";
  return Number(raw).toFixed(2);
}
