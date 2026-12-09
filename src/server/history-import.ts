// Provider history responses can be capped. Never advance a checkpoint past a
// truncated response: subdivide until every millisecond is covered or fail.
export async function completeHistory<T>(input: {
  from: number;
  to: number;
  fetch: (from: number, to: number) => Promise<{ rows: T[]; hasMore: boolean }>;
  initial?: { rows: T[]; hasMore: boolean };
  depth?: number;
}): Promise<T[]> {
  const page = input.initial ?? await input.fetch(input.from, input.to);
  if (!page.hasMore) return page.rows;
  const depth = input.depth ?? 0;
  if (depth >= 48 || input.to <= input.from) {
    throw new Error("The provider truncated history at a single timestamp. Import stopped without skipping records.");
  }
  const midpoint = Math.floor((input.from + input.to) / 2);
  const left = await completeHistory({ ...input, to: midpoint, initial: undefined, depth: depth + 1 });
  const right = await completeHistory({ ...input, from: midpoint + 1, initial: undefined, depth: depth + 1 });
  return [...left, ...right];
}

export async function boundedHistoryBatch<T>(input: {
  from: Date;
  to: Date;
  fetch: (to: Date) => Promise<T>;
  size: (snapshot: T) => number;
  limit?: number;
}) {
  let to = input.to;
  for (;;) {
    const snapshot = await input.fetch(to);
    if (input.size(snapshot) <= (input.limit ?? 500) || to.getTime() - input.from.getTime() <= 1000) {
      return { snapshot, to };
    }
    to = new Date(Math.floor((input.from.getTime() + to.getTime()) / 2));
  }
}
