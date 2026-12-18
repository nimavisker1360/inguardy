import { trend, notes } from "./repeat";
import type { Kind } from "@/lib/dna";
import prisma from "@/lib/prisma";
import { getActiveSubscription } from "@/lib/active-subscription";
import { personalSandbox } from "@/server/payments/whop-sandbox/personal";
import { whopEnabled } from "@/lib/billing";
import { offers } from "@/server/payments/whop/catalog";
import { audience, eligible } from "@/server/academy/catalog";
import { curriculum, resolveTarget } from "@/server/academy/placement-targets";
import { learningPath } from "@/server/academy/path";
import { scope } from "@/lib/academy/placement";
import type { Report } from "./report";
import { Issue } from "./service";
export async function guidance(id: string, userId: string) {
  const row = await prisma.dnaAttempt.findFirst({
    where: { id, userId, submittedAt: { not: null } },
  });
  if (!row) throw new Issue(404, "missing");
  const report = row.result as unknown as Report;
  const [current, catalog, who, courses] = await Promise.all([
    getActiveSubscription(userId),
    offers(),
    audience(prisma, userId),
    curriculum(prisma),
  ]);
  const tier = current?.plan.tier ?? (current ? "legacy" : "free");
  const hasCoach = !personalSandbox(userId) && await prisma.subscription.count({
    where: {
      userId,
      plan: { tier: "COACH" },
      status: { in: ["ACTIVE", "MANUAL"] },
      expiresAt: { gt: new Date() },
    },
  });
  const plans = catalog.map((p) => ({
    ...p,
    enabled:
      p.enabled &&
      whopEnabled() &&
      tier !== "FULL_PATH" &&
      !(p.tier === "FULL_PATH" && hasCoach),
  }));
  const basic =
    tier === "COACH" || report.title === "new" || report.scores.K.value! < 60;
  const technical = courses.find((c) => c.slug === scope[1]);
  const target = report.lessons?.find(
    (lessonId) =>
      resolveTarget(courses, { lessonId, courseSlug: scope[1] }).status ===
      "ready",
  );
  let next: null | {
    course: string;
    lesson: string;
    title: { en: string; fa: string };
  } = null;
  for (const slug of basic ? [scope[0], scope[1]] : [scope[1], scope[0]]) {
    const c = courses.find((c) => c.slug === slug);
    if (!c || !eligible(c, who)) continue;
    const { path } = await learningPath(prisma, userId, c.id);
    const lesson = path.find(
      (l) =>
        l.access === "OPEN" &&
        l.progress[0]?.access === "OPEN" &&
        !l.progress[0].completedAt,
    );
    if (
      !lesson?.sourceId ||
      (tier === "COACH" && lesson.moduleNumber !== 1) ||
      resolveTarget(
        courses,
        { lessonId: lesson.sourceId, courseSlug: slug },
        who,
      ).status !== "ready"
    )
      continue;
    next = {
      course: c.id,
      lesson: lesson.sourceId,
      title: { en: lesson.titleEn, fa: lesson.titleFa || lesson.titleEn },
    };
    break;
  }
  return {
    trend: await trend(userId, id),
    notes: await notes(userId, row.submittedAt!),
    kind: row.kind as Kind,
    tier,
    plans,
    current: current?.plan.name,
    next,
    target: technical ? target : undefined,
    basic,
  };
}
export type Guidance = Awaited<ReturnType<typeof guidance>>;
