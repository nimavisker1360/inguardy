"use client";
import { useEffect } from "react";
import {
  reportBillingError,
  RetryBilling,
} from "@/components/subscription/BillingBoundary";

export default function PremiumError({
  error,
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  useEffect(() => {
    reportBillingError("page", error);
  }, [error]);
  return <RetryBilling error={error} retry={reset} />;
}
