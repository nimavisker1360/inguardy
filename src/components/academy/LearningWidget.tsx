import { requireActiveSubscription } from "@/lib/subscription";
import { modules, step } from "@/lib/academy/overview";
import { getManagedCourse, getManagedCourses } from "@/server/academy/managed";
import { overview } from "@/server/academy/overview";
import { ContinueLearning, LearningCard } from "./ContinueLearning";

export async function LearningWidget({ userId }: { userId: string }) {
  try {
    // The dashboard layout and page can render concurrently on first sign-in.
    await requireActiveSubscription();
    const courses = await getManagedCourses(userId);
    const data = await overview(userId, "en", courses);
    if (data) {
      const { started, lesson, done, quiz, lessons } = step(data);
      if (!lessons.length) return null;
      return (
        <LearningCard
          started={started}
          lesson={lesson}
          done={done}
          quiz={quiz}
          test={!!(data.entry.canTest || data.entry.ongoing) && !data.entry.result}
          count={lessons.length}
          moduleCount={modules(data.catalog).length}
        />
      );
    }
    for (const item of courses) {
      const course = await getManagedCourse(userId, item.id);
      if (course.canStart || course.phase !== "CONFIGURING") return <ContinueLearning course={course} />;
    }
    return null;
  } catch {
    console.error("Learning widget unavailable");
    return null;
  }
}
