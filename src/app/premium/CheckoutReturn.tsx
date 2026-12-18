"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock3, AlertCircle } from "lucide-react";
import Link from "next/link";
import { paymentMessage } from "@/lib/sandbox-status";
import { useLanguage } from "@/lib/language-context";
import { Button } from "@/components/ui/button";

export function CheckoutReturn({
  status,
  test,
}: {
  status: string;
  test: boolean;
}) {
  const fa = useLanguage().language === "fa";
  const router = useRouter();
  const [paused, setPaused] = useState(false);
  const pending = status === "pending";
  useEffect(() => {
    if (!pending || paused) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) router.refresh();
    }, 4000);
    const finish = window.setTimeout(() => setPaused(true), 120000);
    return () => {
      clearInterval(timer);
      clearTimeout(finish);
    };
  }, [pending, paused, router]);
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <section
        role="status"
        className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm dark:border-slate-700 dark:bg-slate-900"
      >
        {test && (
          <p className="mb-4 font-bold text-amber-600">
            SANDBOX MODE {"\u2014"} NO REAL MONEY
          </p>
        )}
        {pending ? (
          <Clock3 className="text-blue-500" />
        ) : (
          <AlertCircle className="text-amber-500" />
        )}
        <h1 className="mt-4 text-2xl font-bold">
          {pending
            ? fa
              ? "در حال بررسی پرداخت"
              : "Processing payment"
            : paymentMessage(status, fa)}
        </h1>
        <p className="my-4 text-sm leading-6 text-slate-600 dark:text-slate-300">
          {pending &&
            (paused
              ? fa
                ? "تأیید بیشتر طول کشید. پیش از پرداخت مجدد وضعیت را بررسی کنید."
                : "Confirmation is taking longer than usual. Check again before making another payment."
              : fa
                ? "پس از تأیید وارد داشبورد می‌شوید. دوباره پرداخت نکنید."
                : "We’ll open your dashboard when Whop confirms this payment. Please don’t pay again.")}
        </p>
        <div className="flex flex-wrap gap-3">
          {pending && (
            <Button
              onClick={() => {
                setPaused(false);
                router.refresh();
              }}
            >
              {fa ? "بررسی مجدد" : "Check again"}
            </Button>
          )}
          <Button variant="outline" asChild>
            <Link href="/premium">{fa ? "سوابق پرداخت" : "View billing"}</Link>
          </Button>
        </div>
      </section>
    </main>
  );
}
