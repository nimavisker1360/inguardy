"use client";
import { PlacementEntry } from "./Placement";
import type { PlacementView } from "@/lib/academy/placement";
import { useLanguage } from "@/lib/language-context";
import Link from "next/link";
export function Assessment({
  initial,
  subscribed,
}: {
  initial: PlacementView;
  subscribed: boolean;
}) {
  const fa = useLanguage().language === "fa";
  return (
    <section className="mx-auto max-w-4xl space-y-5 p-4">
      <h1 className="text-2xl font-bold">
        {fa ? "پروفایل معامله‌گر و تعیین سطح" : "Trader profile & placement"}
      </h1>
      <PlacementEntry
        initial={initial}
        profileOnly
        focusTest
        onEntry={() => {}}
      />
      {subscribed && (
        <Link className="block text-blue-600" href="/dashboard/academy">
          {fa ? "بازگشت به مسیر آموزشی" : "Continue learning"}
        </Link>
      )}
      <Link
        className="inline-block rounded-xl bg-blue-600 px-5 py-3 text-white"
        href="/premium"
      >
        {fa ? "مشاهده پلن‌ها" : "View plans"}
      </Link>
    </section>
  );
}
