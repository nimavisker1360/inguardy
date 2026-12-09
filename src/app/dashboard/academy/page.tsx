import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AcademyCourse } from "@/components/academy/AcademyCourse";
import { ApiAuthError } from "@/lib/server-auth";
import { SubscriptionAccessError } from "@/lib/subscription";
import { requireLearner } from "@/server/academy/http";
import { AcademyError, getCourse, getLesson } from "@/server/academy/service";

export const metadata: Metadata = { title: "Learning Path | Inguardy" };
export const dynamic = "force-dynamic";

export default async function AcademyPage() {
  let user;
  try {
    user = await requireLearner();
  } catch (error) {
    if (error instanceof ApiAuthError) redirect("/login?redirect=/dashboard/academy");
    if (error instanceof SubscriptionAccessError) redirect("/premium?reason=subscription-required");
    if (error instanceof AcademyError && error.status === 403) redirect("/admin/dashboard");
    throw error;
  }
  const course = await getCourse(user.id);
  const lesson = course.continueId ? await getLesson(user.id, course.continueId).catch((error: unknown) => {
    if (error instanceof AcademyError && (error.status === 403 || error.status === 404)) return null;
    throw error;
  }) : null;
  return <AcademyCourse initialCourse={course} initialLesson={lesson} />;
}
