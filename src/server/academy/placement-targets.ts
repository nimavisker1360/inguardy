import type { Prisma } from "@prisma/client";
import { scope, validateForm, type Bank, type Destination } from "@/lib/academy/placement";
import { snapshotSchema } from "@/lib/academy/production";
import { eligible, type audience } from "./catalog";

export const beginning = { courseSlug: scope[0], lessonId: "1.1" };
export const bridge = { courseSlug: scope[1], lessonId: "2.0" };
export function sharedCourse(slug: string | null) {
  return scope.some((s) => s === slug);
}
export async function curriculum(db: Prisma.TransactionClient, includeLessons = true) {
  return db.academyCourse.findMany({
    where: { slug: { in: [...scope] } },
    select: {
      id: true,
      slug: true,
      access: true,
      grants: true,
      status: true,
      placementPolicy: true,
      lessons: {
        ...(includeLessons ? {} : { take: 0 }),
        orderBy: { position: "asc" },
        select: {
          id: true,
          position: true,
          sourceId: true,
          moduleNumber: true,
          published: true,
          liveVersionId: true,
          module: { select: { published: true, prerequisite: true } },
          versions: {
            where: { OR: [{ active: true }, { state: { in: ["PROCESSING", "QUEUED"] } }] },
            select: { id: true, state: true, active: true, durationMs: true, snapshot: true },
          },
        },
      },
    },
  });
}
export type Curriculum = Awaited<ReturnType<typeof curriculum>>;
type Target = { courseSlug: string; lessonId: string };
export function resolveTarget(
  courses: Curriculum,
  target: Target,
  who?: Awaited<ReturnType<typeof audience>>,
): Destination {
  const { courseSlug, lessonId } = target;
  const c = courses.find((c) => c.slug === courseSlug);
  const l = c?.lessons.find((l) => l.sourceId === lessonId);
  const result = (status: Destination["status"]): Destination => ({
    courseSlug,
    lessonId,
    status,
    courseId: c?.id ?? "",
    id: l?.id ?? "",
  });
  if (!c || !l || !l.module) return result("missing");
  if (c.status !== "PUBLISHED" || !l.module.published) return result("unpublished");
  if (who && !eligible(c, who)) return result("restricted");
  const first = courseSlug === scope[0] ? beginning : bridge;
  if (lessonId === first.lessonId && (c.lessons[0].id !== l.id || l.module.prerequisite))
    return result("prerequisite");
  const visited = new Set<number>();
  let current: typeof l | undefined = l;
  while (current?.module?.prerequisite) {
    if (current.moduleNumber === null || visited.has(current.moduleNumber)) return result("prerequisite");
    visited.add(current.moduleNumber);
    const before: NonNullable<typeof l> = current;
    current = c.lessons.find(
      (p) =>
        p.moduleNumber === before.module!.prerequisite &&
        p.published &&
        p.module?.published &&
        p.position < before.position,
    );
    if (!current) return result("prerequisite");
  }
  const live = l.versions.find((v) => v.id === l.liveVersionId && v.active && v.state === "READY");
  if (l.published && live?.durationMs && snapshotSchema.safeParse(live.snapshot).success)
    return result("ready");
  if (l.versions.some((v) => ["QUEUED", "PROCESSING"].includes(v.state))) return result("processing");
  return result("unpublished");
}
export function checkRoutes(f: Bank, courses: Curriculum) {
  const errors = validateForm(f),
    warnings: string[] = [];
  let previous = -1;
  const routes = f.ranges.map((r, i) => {
    const dest = resolveTarget(courses, r);
    const c = courses.find((c) => c.id === dest.courseId);
    const index = c?.lessons.findIndex((l) => l.id === dest.id) ?? -1;
    const position = (r.courseSlug === scope[1] ? 1000000 : 0) + index;
    const field = "ranges." + i + " (" + r.courseSlug + " / " + r.lessonId + ") • ";
    if (position < previous) errors.push(field + "order");
    previous = position;
    if (dest.status === "processing" && c?.lessons[index]?.published) warnings.push(field + "processing");
    else if (dest.status !== "ready") errors.push(field + dest.status);
    return dest;
  });
  return { errors, warnings, routes };
}
