import { whopEnabled } from "@/lib/billing";
import { z } from "zod";
import type { AcademyPlacementAttempt } from "@prisma/client";
import {
  scope,
  selected,
  identifier,
  locales,
  type PlacementResult,
  type PlacementView,
  type PublicItem,
  type ResponsePair,
  type Destination,
} from "@/lib/academy/placement";
import { AcademyError } from "./service";
import { write } from "./managed";
import { learningPath, syncPath } from "./path";
import {allowed as hasRight} from "@/lib/entitlements"
import { audience, eligible } from "./catalog";
import {
  beginning,
  bridge,
  curriculum,
  resolveTarget,
} from "./placement-targets";
import { prepareQuestions, scoreForm } from "./placement-form";
import type { Snapshot } from "./placement-admin";

const attempt = { id: identifier, sequence: z.number().int().nonnegative() };
const request = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.enum(["read", "begin", "direct", "advance"]),
    locale: locales,
  }),
  z.strictObject({
    action: z.literal("save"),
    locale: locales,
    ...attempt,
    cursor: z.number().int().nonnegative(),
    response: z
      .strictObject({ questionId: identifier, optionId: identifier })
      .optional(),
  }),
  z.strictObject({ action: z.literal("submit"), locale: locales, ...attempt }),
  z.strictObject({
    action: z.literal("choose"),
    locale: locales,
    id: identifier,
    lesson: identifier,
  }),
]);

function attemptView(a: AcademyPlacementAttempt) {
  return {
    id: a.id,
    sequence: a.sequence,
    cursor: a.cursor,
    questions: a.questions as unknown as PublicItem[],
    responses: a.responses as unknown as ResponsePair[],
  };
}
const conflict = () => new AcademyError(409, "contentChanged");
export async function placementLearner(
  userId: string,
  input: unknown,
  profileOnly = false,
): Promise<PlacementView> {
  const parsed = request.safeParse(input);
  if (!parsed.success) throw new AcademyError(400, "invalidInput");
  const cmd = parsed.data,
    { locale, action } = cmd;
  return write(userId, async (db) => {
    const who = await audience(db, userId);
    const courses = await curriculum(
      db,
      action !== "save" && action !== "begin",
    );
    const personal=hasRight(who.rights,'path')
    const testAllowed=hasRight(who.rights,'placement')
    if ((!testAllowed&&["begin","save","submit","choose"].includes(action))||(!personal&&action==="choose"))throw new AcademyError(403,"forbidden")
    const access = courses.filter((c) => eligible(c, who));
    const assessment = profileOnly || (whopEnabled() && !access.length);
    if (assessment && ["advance", "direct", "choose"].includes(action))
      throw new AcademyError(403, "forbidden");
    const allowed = assessment
      ? courses.filter((c) => c.status === "PUBLISHED")
      : access;
    if (!allowed.length) throw new AcademyError(403, "forbidden");
    const enrollment = await db.academyEnrollment.findMany({
      where: {
        userId,
        courseId: { in: courses.map((c) => c.id) },
        startLessonId: { not: "" },
      },
    });
    const current =
      enrollment.find((e) => !e.finishedAt) ??
      enrollment.find(
        (e) => e.courseId === courses.find((c) => c.slug === scope[1])?.id,
      ) ??
      enrollment[0];
    const destination = (
      t: typeof beginning | { courseSlug: string; lessonId: string },
    ) => resolveTarget(courses, t, who);
    const view: PlacementView = { locale, canTest: false };
    async function enroll(
      target: Destination,
      result?: PlacementResult,
      revision?: number,
    ) {
      if (target.status === "restricted")
        throw new AcademyError(403, "forbidden");
      if (target.status !== "ready") throw new AcademyError(409, "preparing");
      const courseId = target.courseId;
      if (enrollment.some((e) => e.courseId === courseId)) throw conflict();
      const startLessonId = target.id;
      const data = {
        startLessonId,
        placementScore: result
          ? Math.round((result.raw * 100) / result.total)
          : 0,
        level: result?.level ?? "",
        categories: result?.categories.map((c) => ({
          name: c.name,
          score: Math.round((100 * c.correct) / c.total),
        })),
        rulesRevision: revision ?? 0,
      };
      const key = { userId, courseId };
      await db.academyEnrollment.upsert({
        where: { userId_courseId: key },
        create: { ...data, ...key },
        update: data,
      });
      const { path } = await syncPath(db, userId, courseId);
      if (path.find((l) => l.id === startLessonId)?.access !== "OPEN")
        throw new AcademyError(409, "preparing");
      const exempt = path.filter((l) => l.access === "EXEMPT").map((l) => l.id);
      // Earlier courses are outside syncPath's course boundary. Preserve any
      // existing achievements and never issue completion credit for placement.
      if (result && target.courseSlug === scope[1]) {
        const previous = courses.find(
          (c) => c.slug === scope[0] && c.status === "PUBLISHED",
        );
        const ids =
          previous?.lessons
            .filter((l) => l.published && l.module?.published)
            .map((l) => l.id) ?? [];
        if (ids.length) {
          await db.academyProgress.createMany({
            data: ids.map((lessonId) => ({
              userId,
              lessonId,
              access: "EXEMPT",
            })),
            skipDuplicates: true,
          });
          exempt.unshift(...ids);
        }
      }
      if (!result && exempt.length) throw new AcademyError(409, "prerequisite");
      await db.academyActivity.create({
        data: {
          ...key,
          lessonId: startLessonId,
          event: result ? "placement" : "start-first",
          details: { ...data, exempt },
        },
      });
      return { ...view, continueId: courseId };
    }
    if (current && !assessment) {
      if (action !== "read" && action !== "advance") throw conflict();
      const foundation = courses.find((c) => c.slug === scope[0]);
      const last = foundation?.lessons
        .filter((l) => l.published && l.module?.published)
        .at(-1);
      if (
        enrollment.length === 1 &&
        current.courseId === foundation?.id &&
        current.finishedAt &&
        last
      ) {
        const state = await learningPath(db, userId, current.courseId);
        if (
          state.done &&
          state.path.find((l) => l.id === last.id)?.progress[0]?.completedAt
        ) {
          const next = destination(bridge);
          if (action === "advance") return enroll(next);
          if (next.status !== "restricted") view.direct = next;
        }
      }
      if (action === "advance") throw new AcademyError(403, "locked");
      if (allowed.some((c) => c.id === current.courseId))
        view.continueId = current.courseId;
      return view;
    }
    if (action === "advance") throw new AcademyError(403, "locked");

    const attempts = db.academyPlacementAttempt;
    const latest = await attempts.findFirst({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: { revision: true },
    });
    const pinned = latest?.revision.form as unknown as Snapshot | undefined;
    const live =
      action === "save"
        ? null
        : await db.academyPlacementRevision.findFirst({
            where: { locale, published: true },
            orderBy: { revision: "desc" },
          });
    const form = live?.form as unknown as Snapshot | undefined;
    if (action === "read" || action === "direct") {
      const first = destination(beginning);
      const other = await db.academyPlacementRevision.findFirst({
        where: { locale: locale === "en" ? "fa" : "en", published: true },
        orderBy: { revision: "desc" },
        select: { form: true },
      });
      // A launch exception expires permanently at the first shared publication.
      const waitingForLaunch =
        process.env.ACADEMY_DIRECT_UNTIL_PLACEMENT === "1" && !live && !other;
      const required =
        (!waitingForLaunch &&
          allowed.some((c) => c.placementPolicy === "REQUIRED")) ||
        form?.mode === "REQUIRED" ||
        (other?.form as unknown as Snapshot | undefined)?.mode === "REQUIRED";
      if (!assessment && (!required || !testAllowed || (!personal&&!!latest?.submittedAt)) && first.status !== "restricted")
        view.direct = first;
      if (action === "direct") {
        if (!view.direct) throw new AcademyError(403, "placementUnavailable");
        return enroll(first);
      }
    }
    if (form) view.questionCount = selected(form).length;
    const canOffer = testAllowed &&
      !!form && allowed.some((c) => c.placementPolicy !== "FIRST_ELIGIBLE");
    const inProgress = latest && !latest.submittedAt;
    if (!testAllowed) return view
    if (inProgress && latest && pinned) {
      view.locale = pinned.locale;
      const prior = attemptView(latest);
      if (action === "save" || action === "submit") {
        if (cmd.id !== latest.id || cmd.sequence !== latest.sequence)
          throw conflict();
        if (action === "save") {
          const r = cmd.response;
          if (
            cmd.cursor >= prior.questions.length ||
            (r &&
              !prior.questions.some(
                (q) =>
                  q.id === r.questionId &&
                  q.options.some((o) => o.id === r.optionId),
              ))
          )
            throw new AcademyError(422, "invalidInput");
          const responses = r
            ? [
                ...prior.responses.filter((a) => a.questionId !== r.questionId),
                r,
              ]
            : prior.responses;
          const updated = await attempts.update({
            where: { id: latest.id },
            data: { responses, cursor: cmd.cursor, sequence: { increment: 1 } },
          });
          return { ...view, ongoing: attemptView(updated) };
        }
        const result = scoreForm(pinned, prior.responses);
        await attempts.update({
          where: { id: latest.id },
          data: { result, submittedAt: new Date(), sequence: { increment: 1 } },
        });
        view.result = result;
      } else if (action === "read" || action === "begin")
        return { ...view, resume: true, ongoing: prior };
      else throw conflict();
    } else if (action === "save" || action === "submit") throw conflict();
    const count = await attempts.count({
      where: { userId, submittedAt: { not: null } },
    });
    view.canTest = canOffer && count <= (form?.retakes ?? 0);
    if (action === "begin") {
      if (!view.canTest || !live || !form)
        throw new AcademyError(409, "placementUnavailable");
      const created = await attempts.create({
        data: {
          userId,
          revisionId: live.id,
          questions: prepareQuestions(form),
        },
      });
      await db.academyActivity.create({
        data: {
          userId,
          courseId: allowed[0].id,
          event: "placement-start",
          details: { revision: live.revision, attempt: created.id },
        },
      });
      return { ...view, ongoing: attemptView(created) };
    }
    if (latest && pinned) {
      const result =
        view.result ?? (latest.result as unknown as PlacementResult);
      const routes = pinned.routes ?? [];
      const end = routes.findIndex(
        (r) =>
          r.courseSlug === result.courseSlug && r.lessonId === result.lessonId,
      );
      if (end < 0) throw conflict();
      const starts = routes
        .slice(0, end + 1)
        .reverse()
        .map((route) => {
          const now = destination(route);
          if (now.id !== route.id || now.courseId !== route.courseId)
            now.status = "missing";
          return now;
        });
      if (action === "choose") {
        if (assessment) throw new AcademyError(403, "forbidden");
        const target = starts.find((d) => d.id === cmd.lesson);
        if (!target || cmd.id !== latest.id) throw conflict();
        return enroll(target, result, latest.revision.revision);
      }
      return {
        ...view,
        locale: pinned.locale,
        result,
        starts:personal?starts:[],
        attemptId: latest.id,
        canRetake: view.canTest,
      };
    }
    if (action === "choose") throw conflict();
    return view;
  });
}
