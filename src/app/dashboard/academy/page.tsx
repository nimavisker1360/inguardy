import { Entry } from "@/components/dna/Entry";
import { paidTier } from "@/server/plan-tools";
import { enabled as dnaEnabled } from "@/server/dna/model";
import { whopEnabled } from "@/lib/billing";
import { Assessment } from "@/components/academy/Assessment";
import { placementLearner } from "@/server/academy/placement-learner";
import Link from "next/link";
import { LearningLanguageScope } from "@/lib/language-context";
import { overview } from "@/server/academy/overview";
import { sharedCourse } from "@/server/academy/placement-targets";
import { step } from "@/lib/academy/overview";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AcademyCourse } from "@/components/academy/AcademyCourse";
import { ApiAuthError } from "@/lib/server-auth";
import { SubscriptionAccessError } from "@/lib/subscription";
import { requireLearner } from "@/server/academy/http";
import { AcademyError, getCourse, getLesson } from "@/server/academy/service";
import { getManagedCourse, getManagedCourses } from "@/server/academy/managed";
import { ManagedLearningPath } from "@/components/academy/ManagedCourse";
import { technicalCourseId } from "@/lib/academy/production";

export const metadata: Metadata = { title: "Learning Path | Inguardy" };
export const dynamic = "force-dynamic";

export default async function AcademyPage({
  searchParams,
}: {
  searchParams: Promise<{
    course?: string;
    lang?: string;
    open?: string;
    test?: string;
  }>;
}) {
  let user;
  try {
    user = await requireLearner(true);
  } catch (error) {
    if (error instanceof ApiAuthError)
      redirect("/login?redirect=/dashboard/academy");
    if (error instanceof SubscriptionAccessError)
      redirect("/premium?reason=subscription-required");
    if (error instanceof AcademyError && error.status === 403)
      redirect("/admin/dashboard");
    throw error;
  }
  const subscribed = await requireLearner()
    .then(() => true)
    .catch((error) => {
      if (error instanceof SubscriptionAccessError) return false;
      throw error;
    });
  // The first subscription check may activate the account's trial. Read
  // eligibility only after it settles, including on a direct Academy visit.
  const [courses, query] = await Promise.all([
    getManagedCourses(user.id),
    searchParams,
  ]);
  if (query.test === "1" || (whopEnabled() && !subscribed && !courses.length)) {
    const locale = query.lang === "fa" ? "fa" : "en";
    const initial = await placementLearner(
      user.id,
      { action: "read", locale: "en" },
      true,
    );
    return (
      <LearningLanguageScope language={locale}>
        {dnaEnabled() && <Entry fa={locale === "fa"} />}
        <Assessment
          initial={initial}
          subscribed={subscribed || courses.some((c) => sharedCourse(c.slug))}
        />
      </LearningLanguageScope>
    );
  }
  if (!subscribed && !courses.length)
    return (
      <section className="mx-auto max-w-2xl space-y-4 rounded-2xl border bg-white p-6 dark:bg-slate-900">
        <h1 className="text-xl font-bold">
          {query.lang === "fa"
            ? "اشتراک فعال لازم است"
            : "Active subscription required"}
        </h1>
        <p>
          {query.lang === "fa"
            ? "برای مشاهده دوره‌ها اشتراک خود را فعال کنید."
            : "Activate or renew your subscription to browse the Learning Path and play lessons."}
        </p>
        <Link
          className="inline-block font-semibold text-blue-600 dark:text-blue-300"
          href="/premium?reason=subscription-required"
        >
          {query.lang === "fa" ? "مشاهده اشتراک‌ها" : "View subscription plans"}
        </Link>
      </section>
    );
  const course = subscribed ? await getCourse(user.id) : null;
  if (
    !course ||
    !course.lessons.length ||
    (query.course !== "legacy" && courses.length)
  ) {
    const filter = courses.find(
      (c) => c.id === query.course || c.slug === query.course,
    );
    const locale = query.lang === "fa" ? "fa" : "en";
    if (!filter || sharedCourse(filter.slug)) {
      const data = await overview(user.id, locale, courses);
      if (data) {
        const current = step(data);
        const initial = current.course ?? data.catalog[0];
        return (
          <LearningLanguageScope language={locale}>
            {dnaEnabled() && <Entry fa={locale === "fa"} />}
            {subscribed && (await paidTier(user.id)) === "FULL_PATH" && (
              <Link href="/dashboard/academy/certificate" prefetch={false} className="mb-3 inline-flex px-2 py-3 font-semibold text-blue-700 dark:text-blue-300">
                {locale === "fa" ? "گواهی پایان دوره" : "Completion certificate"}
              </Link>
            )}
            {whopEnabled() &&
              !courses.some(
                (c) => c.slug === "inguardy-technical-analysis",
              ) && (
                <Link
                  className="block p-3 font-semibold text-blue-600"
                  href="/premium"
                >
                  {locale === "fa"
                    ? "ارتقا به مسیر کامل برای دوره تکنیکال"
                    : "Upgrade to Full Path for technical analysis"}
                </Link>
              )}
            <ManagedLearningPath
              key={[filter?.id, locale, query.open, query.test].join("/")}
              initial={initial}
              overview={data}
              filter={filter?.id}
              open={query.open === "1"}
              test={query.test === "1"}
              courses={courses
                .filter((c) => !sharedCourse(c.slug))
                .map((c) => ({
                  id: c.id,
                  title: { en: c.titleEn, fa: c.titleFa },
                }))}
              legacy={Boolean(course?.lessons.length)}
            />
          </LearningLanguageScope>
        );
      }
    }
    const selected = filter ?? courses[0];
    const initial = selected
      ? await getManagedCourse(user.id, selected.id)
      : {
          id: technicalCourseId,
          title: { en: "Learning Path", fa: "مسیر یادگیری" },
          phase: "CONFIGURING" as const,
          placement: null,
          lessons: [],
          continueId: null,
          pathComplete: false,
          final: null,
          finalResult: null,
        };
    return (
      <ManagedLearningPath
        key={initial.id}
        initial={initial}
        courses={courses.map((c) => ({
          id: c.id,
          title: { en: c.titleEn, fa: c.titleFa },
        }))}
        legacy={Boolean(course?.lessons.length)}
      />
    );
  }
  const lesson = course.continueId
    ? await getLesson(user.id, course.continueId).catch((error: unknown) => {
        if (
          error instanceof AcademyError &&
          (error.status === 403 || error.status === 404)
        )
          return null;
        throw error;
      })
    : null;
  return <AcademyCourse initialCourse={course} initialLesson={lesson} />;
}
