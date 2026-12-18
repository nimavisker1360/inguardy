import type { Suggestion } from "@/lib/dna-recommendation";

export function Recommendation({
  value,
  fa,
}: {
  value: Suggestion;
  fa: boolean;
}) {
  const t = (en: string, ir: string) => (fa ? ir : en);
  const name =
    value.plan === "COACH"
      ? "Inguardy Coach"
      : value.plan === "FULL_PATH"
        ? "Inguardy Full Path"
        : value.plan === "free"
          ? t("Stay free", "ادامه رایگان")
          : t("Compare both plans", "مقایسه هر دو پلن");
  return (
    <div
      className="text-start space-y-2 px-1 sm:px-3"
      data-recommendation={value.plan}
    >
      <b className="block text-base">
        {t("Recommended for You", "پیشنهاد برای شما")} · <bdi>{name}</bdi>
      </b>
      {value.uncertain && (
        <div className="text-sm font-medium">
          {t(
            "Limited evidence · Compare before deciding",
            "شواهد محدود است · قبل از تصمیم مقایسه کنید",
          )}
        </div>
      )}
      <ul className="list-disc ps-5 text-sm leading-6 space-y-1">
        {value.reasons.map((reason, i) => (
          <li key={i}>{reason[fa ? "fa" : "en"]}</li>
        ))}
      </ul>
      {value.plan === "FULL_PATH" && (
        <div className="text-sm leading-6 border-t border-current/10 pt-2">
          {t(
            "If you only need the journal, risk tools or AI Coach, the lower-priced Coach plan covers those.",
            "اگر فقط ژورنال، ابزار ریسک یا مربی هوشمند می‌خواهید، پلن ارزان‌تر Coach این امکانات را دارد.",
          )}
        </div>
      )}
      <div className="text-xs leading-5">
        {t(
          "Your choice is optional. Assessment answers never affect prices.",
          "انتخاب با شماست. پاسخ‌های ارزیابی روی قیمت اثر ندارند.",
        )}
      </div>
    </div>
  );
}
