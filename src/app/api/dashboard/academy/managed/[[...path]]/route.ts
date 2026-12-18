import { z } from "zod";
import { placementLearner } from "@/server/academy/placement-learner";
import { getSession, ApiAuthError } from "@/lib/server-auth";
import { answerSchema } from "@/lib/academy/production";
import { academyError, academyJson, readAcademyJson, requireLearner } from "@/server/academy/http";
import {
  assignPlacement,
  getManagedCourse,
  getManagedLesson,
  lessonAsset,
  openPlayback,
  reportPlayback,
  stream,
  takeFinal,
  takeLessonQuiz,
} from "@/server/academy/managed";
import { playbackReportSchema } from "@/server/academy/rules";
import { AcademyError } from "@/server/academy/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ path?: string[] }> };

const requests = new Map<string, { until: number; count: number }>();
async function identity() {
  const user = await requireLearner(true);
  const now = Date.now();
  const bucket = requests.get(user.id);
  if (!bucket || bucket.until <= now) requests.set(user.id, { count: 1, until: now + 60000 });
  else if (++bucket.count > 240) throw new AcademyError(429, "rateLimit");
  if (requests.size > 1000) for (const [k, v] of requests) if (v.until < now) requests.delete(k);
  const session = await getSession();
  if (!session?.session.id) throw new ApiAuthError(401, "Unauthorized");
  return { userId: user.id, sessionId: session.session.id };
}

function parse<T>(schema: z.ZodType<T>, data: unknown) {
  const result = schema.safeParse(data);
  if (!result.success) throw new AcademyError(400, "invalidInput");
  return result.data;
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { userId, sessionId } = await identity();
    const { path = [] } = await params;
    const [kind, id, action] = path;
    if (path.length === 2 && kind === "course") return academyJson(await getManagedCourse(userId, id));
    if (path.length === 2 && kind === "lesson")
      return academyJson(
        await getManagedLesson(userId, id, new URL(request.url).searchParams.get("language") ?? undefined),
      );
    if (path.length === 3 && kind === "lesson" && (action === "cover" || action === "captions"))
      return await lessonAsset(request, userId, id, action);
    if (path.length === 3 && kind === "stream")
      return await stream(request, userId, sessionId, parse(z.string().regex(/^[a-f0-9]{64}$/), id), action);
    throw new AcademyError(404, "notFound");
  } catch (error) {
    return academyError(error);
  }
}

export const HEAD = GET;

export async function POST(request: Request, { params }: Context) {
  try {
    const { userId, sessionId } = await identity();
    const { path = [] } = await params;
    const [kind, id, action] = path;
    if (path.length===1 && kind==="assessment") return academyJson(await placementLearner(userId,await readAcademyJson(request,8192),true));
    if (path.length === 1 && kind === "placement")
      return academyJson(await placementLearner(userId, await readAcademyJson(request, 8192)));
    if (path.length !== 3) throw new AcademyError(404, "notFound");
    const body = await readAcademyJson(request, 8192);
    if(kind==="course"&&action==="start")return academyJson(await getManagedCourse(userId,id,false,true));
    if (kind === "course" && action === "begin") return academyJson(await getManagedCourse(userId, id, true));
    if (kind === "course" && action === "placement")
      return academyJson(await assignPlacement(userId, id, parse(answerSchema, body)));
    if (kind === "course" && action === "final")
      return academyJson(await takeFinal(userId, id, parse(answerSchema, body)));
    if (kind === "lesson" && action === "quiz")
      return academyJson(await takeLessonQuiz(userId, id, parse(answerSchema, body)));
    if (kind === "lesson" && action === "play") {
      const { versionId } = parse(z.object({ versionId: z.uuid() }), body);
      return academyJson(await openPlayback(userId, sessionId, id, versionId));
    }
    if (kind === "stream" && action === "report")
      return academyJson(
        await reportPlayback(
          userId,
          sessionId,
          parse(z.string().regex(/^[a-f0-9]{64}$/), id),
          parse(playbackReportSchema, body),
        ),
      );
    throw new AcademyError(404, "notFound");
  } catch (error) {
    return academyError(error);
  }
}
