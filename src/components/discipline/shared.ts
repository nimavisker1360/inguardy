export const api = "/api/journal/analytics/discipline";
export async function request<T>(url: string, body?: object, signal?: AbortSignal): Promise<T> {
  const r = await fetch(api + url, {
    signal,
    cache: "no-store",
    ...(body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : {}),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.message || "Request failed. Try again.");
  return data;
}
export function fmt(x: number | null | undefined, suffix = "") {
  return x == null || !Number.isFinite(x)
    ? "N/A"
    : x.toLocaleString("en-US", { maximumFractionDigits: 2 }) + suffix;
}
export const pct = (n: number | null) => fmt(n, "%");
export const money = (n: number | null, currency: string | null) =>
  currency ? fmt(n, " " + currency) : "N/A";
export type ShowTrades = (ids: string[], label: string) => void;
