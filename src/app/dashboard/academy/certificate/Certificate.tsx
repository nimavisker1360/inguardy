"use client";
import Link from "next/link";
import { Award, Printer } from "lucide-react";
import { useLanguage } from "@/lib/language-context";

export function Certificate({
  completion,
}: {
  completion: { name: string; date: string; id: string } | null;
}) {
  const fa = useLanguage().language === "fa";
  const t = (en: string, faText: string) => (fa ? faText : en);
  const link = (
    <Link
      className="font-semibold text-blue-700 dark:text-blue-300"
      href="/dashboard/academy"
    >
      {t("Return to learning path", "بازگشت به مسیر یادگیری")}
    </Link>
  );
  if (!completion)
    return (
      <section
        dir={fa ? "rtl" : "ltr"}
        className="mx-auto max-w-xl space-y-4 rounded-3xl border border-slate-200 bg-white p-8 text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
      >
        <Award className="text-blue-600" size={38} />
        <h1 className="text-2xl font-bold">
          {t("Full Path certificate", "گواهی مسیر کامل")}
        </h1>
        <p className="leading-7">
          {t(
            "Complete the required lessons and pass the quizzes in your assigned path, including technical analysis. Your printable certificate will appear here.",
            "درس‌های الزامی مسیر خود از جمله تحلیل تکنیکال را به پایان برسان و در آزمون‌ها قبول شو. گواهی قابل چاپ اینجا نمایش داده می‌شود.",
          )}
        </p>
        <div>{link}</div>
      </section>
    );
  return (
    <main dir={fa ? "rtl" : "ltr"} className="mx-auto max-w-4xl space-y-6">
      <style>{`@media print{
     @page{size:landscape;margin:12mm}
     body *:has(#path-certificate){display:block!important;height:auto!important;width:100%!important;max-width:none!important;min-height:0!important;overflow:visible!important;margin:0!important;padding:0!important;background:white!important;transform:none!important}
     body *:not(:has(#path-certificate)):not(#path-certificate):not(#path-certificate *){display:none!important}
     #path-certificate{margin:0!important;box-shadow:none!important;break-inside:avoid;print-color-adjust:exact}
   }`}</style>
      <div className="flex flex-wrap items-center justify-between gap-4">
        {link}
        <button
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 font-semibold text-white"
          onClick={() => window.print()}
        >
          <Printer size={18} />
          {t("Print or save PDF", "چاپ یا ذخیره PDF")}
        </button>
      </div>
      <article
        id="path-certificate"
        className="border-[6px] border-[#173779] bg-white p-2 text-center text-[#0e265a] shadow-sm"
      >
        <div className="border border-[#bc9044] px-5 py-10 sm:p-12">
          <div
            className="flex items-center justify-center gap-2 text-xl font-semibold"
            dir="ltr"
          >
            <Award size={32} color="#aa7927" /> Inguardy
          </div>
          <h1 className="mt-8 font-serif text-3xl leading-tight sm:text-5xl">
            {t("Certificate of completion", "گواهی پایان دوره")}
          </h1>
          <p className="mt-8 text-slate-600">{t("Awarded to", "تقدیم به")}</p>
          <p
            dir="auto"
            className="mx-auto my-4 max-w-xl break-words border-b border-[#bc9044] pb-4 text-3xl font-bold"
          >
            {completion.name}
          </p>
          <p>
            {t(
              "For completing the assigned lessons and assessments of",
              "برای تکمیل درس‌ها و آزمون‌های تعیین‌شده در",
            )}
          </p>
          <p dir="ltr" className="mt-2 text-xl font-bold">
            Inguardy Full Path
          </p>
          <div className="mt-10 flex flex-wrap justify-between gap-3 text-sm">
            <span>
              {t("Completed", "پایان دوره")} <bdi>{completion.date}</bdi>
            </span>
            <span dir="ltr">ID · {completion.id}</span>
          </div>
        </div>
      </article>
    </main>
  );
}
