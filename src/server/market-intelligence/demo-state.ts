import prisma from "@/lib/prisma";
import type { DemoFeed } from "@/lib/market-intelligence/types";

export async function readDemoState(retention: number, frequency: number): Promise<DemoFeed> {
  const row = await prisma.marketDemoState.findUnique({ where: { id: "lmax" } });
  if (!row || Date.now() - row.updatedAt.getTime() > Math.max(20_000, frequency * 4000)) {
    return { status: "Worker unavailable", books: [], instruments: [] };
  }
  const payload = row.payload as DemoFeed;
  const now = Date.now();
  return {
    ...payload,
    books: payload.books.filter(book => now - book.source.timestamp <= retention * 60_000).map(book => ({
      ...book,
      source: {
        ...book.source,
        freshness: book.source.marketStatus !== "closed" && (now - book.source.timestamp > Math.max(5000, frequency * 3000) || payload.status !== "Connected")
          ? "stale" : "current",
      },
    })),
  };
}
