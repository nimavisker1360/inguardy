import { scope, type Locale } from "@/lib/academy/placement";
import type { Overview } from "@/lib/academy/overview";
import { getManagedCourse, getManagedCourses } from "./managed";
import { placementLearner } from "./placement-learner";

export async function overview(
  userId: string,
  locale: Locale,
  courses?: Awaited<ReturnType<typeof getManagedCourses>>,
): Promise<Overview | null> {
  const accessible = courses ?? (await getManagedCourses(userId));
  const catalog = [];
  for (const slug of scope) {
    const course = accessible.find((c) => c.slug === slug);
    if (course) catalog.push(await getManagedCourse(userId, course.id));
  }
  if (!catalog.length) return null;
  const entry = await placementLearner(userId, { action: "read", locale });
  return { catalog, entry };
}
