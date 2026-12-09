import type { Candle, MarketTimeframe } from "@/server/market/market-data-service";

export type BacktestImport = { frame: MarketTimeframe; candles: Candle[] };

async function storage<T>(sessionId: string, value?: BacktestImport): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("inguardy-replay-imports", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("sessions");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Replay storage is busy."));
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction("sessions", value ? "readwrite" : "readonly");
      const store = transaction.objectStore("sessions");
      const request = value ? store.put(value, sessionId) : store.get(sessionId);
      transaction.oncomplete = () => resolve(request.result as T);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export const saveBacktestImport = (sessionId: string, value: BacktestImport) => storage<void>(sessionId, value);
export const getBacktestImport = (sessionId: string) => storage<BacktestImport | undefined>(sessionId);
