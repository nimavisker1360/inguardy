import { createHash } from "node:crypto";
import prisma from "@/lib/prisma";
import { scope } from "@/lib/academy/placement";
import { learningPath } from "@/server/academy/path";
import { getManagedCourses } from "@/server/academy/managed";
import { toolOwner } from "@/server/plan-tools";
import { Certificate } from "./Certificate";

export default async function Page() {
  const user = await toolOwner(true);
  const courses = await getManagedCourses(user.id);
  const technical = courses.find((c) => c.slug === scope[1]);
  const foundation = courses.find((c) => c.slug === scope[0]);
  const completion =
    technical &&
    foundation &&
    (await prisma.$transaction(async (tx) => {
      const tech = await learningPath(tx, user.id, technical.id);
      const finished = tech.enrollment?.finishedAt;
      if (
        !finished ||
        !tech.done ||
        !tech.path.some((l) => l.included && l.progress[0]?.completedAt)
      )
        return null;
      const base = await learningPath(tx, user.id, foundation.id);
      // Placement can exempt the earlier curriculum without creating a Foundations enrollment.
      const exempt = base.path
        .filter((l) => l.published)
        .every((l) => l.access === "EXEMPT");
      if (!exempt && (!base.done || !base.enrollment?.finishedAt)) return null;
      const course = await tx.academyCourse.findUniqueOrThrow({
        where: { id: technical.id },
        select: { finalExam: true },
      });
      if (
        course.finalExam &&
        !(await tx.academyFinalAttempt.findFirst({
          where: {
            userId: user.id,
            courseId: technical.id,
            passed: true,
            createdAt: { gt: tech.enrollment?.resetAt ?? new Date(0) },
          },
          select: { passed: true },
        }))
      )
        return null;
      const id = createHash("sha256")
        .update([user.id, technical.id, +finished].join("/"))
        .digest("hex")
        .slice(0, 16)
        .toUpperCase();
      return { id, date: finished.toISOString().slice(0, 10), name: user.name };
    }));
  return <Certificate completion={completion ?? null} />;
}
