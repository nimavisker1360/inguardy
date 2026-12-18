"use client";
import { Component, type ReactNode } from "react";
import { useLanguage } from "@/lib/language-context";

type Area = "page" | "history" | "credits" | "checkout" | "account" | "offers";
function isChunkError(error: Error) {
  return (
    error.name === "ChunkLoadError" ||
    /Loading chunk|dynamically imported module|Importing a module script failed/i.test(
      error.message,
    )
  );
}
export function reportBillingError(area: Area, error: Error) {
  const kind = isChunkError(error)
    ? "chunk"
    : error.name === "RangeError"
      ? "range"
      : error.name === "TypeError"
        ? "type"
        : "render";
  // Never transmit messages, stack frames, URLs, account data or checkout metadata.
  void fetch("/api/billing/client-error", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ area, kind }),
    keepalive: true,
  }).catch(() => {});
}
export function RetryBilling({
  error,
  retry,
}: {
  error: Error;
  retry: () => void;
}) {
  const fa = useLanguage().language === "fa";
  return (
    <div
      role="alert"
      className="mx-auto my-5 max-w-xl rounded-xl border p-5 text-center"
    >
      <p>
        {fa
          ? "این بخش بارگذاری نشد. دوباره تلاش کنید."
          : "This section could not load. Please try again."}
      </p>
      <button
        type="button"
        className="mt-3 rounded-lg bg-blue-600 px-5 py-2 font-semibold text-white"
        onClick={() => (isChunkError(error) ? location.reload() : retry())}
      >
        {fa ? "تلاش دوباره" : "Retry"}
      </button>
    </div>
  );
}
export class BillingBoundary extends Component<
  { area: Area; children: ReactNode; onRetry?: () => void },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    reportBillingError(this.props.area, error);
  }
  render() {
    return this.state.error ? (
      <RetryBilling
        error={this.state.error}
        retry={() => {
          this.props.onRetry?.();
          this.setState({ error: null });
        }}
      />
    ) : (
      this.props.children
    );
  }
}
