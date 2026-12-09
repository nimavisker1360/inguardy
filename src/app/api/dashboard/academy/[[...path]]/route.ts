import { z } from "zod";
import { academyError, academyJson, readAcademyJson, requireLearner } from "@/server/academy/http";
import { mediaResponse } from "@/server/academy/media";
import { playbackInput } from "@/server/academy/playback";
import {
  AcademyError, getCourse, getLesson, getLessonMedia, mediaKinds, quizInput, recordPlayback, submitQuiz,
} from "@/server/academy/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Context = { params: Promise<{ path?: string[] }> };
const mediaKind = z.enum(mediaKinds);

export async function GET(request: Request, context: Context) {
  try {
    const user = await requireLearner();
    const { path = [] } = await context.params;
    const [id, action, kind] = path;
    if (request.method !== "HEAD" && path.length === 0) return academyJson(await getCourse(user.id));
    if (request.method !== "HEAD" && path.length === 1) return academyJson(await getLesson(user.id, id));
    const parsed = mediaKind.safeParse(kind);
    if (path.length === 3 && action === "media" && parsed.success) {
      const file = await getLessonMedia(user.id, id, parsed.data, new URL(request.url).searchParams.get("v"));
      return mediaResponse(request, file);
    }
    throw new AcademyError(404, "notFound");
  } catch (error) {
    return academyError(error);
  }
}

export const HEAD = GET;
const playbackRequest = playbackInput.extend({ revision: z.number().int().positive() });

export async function POST(request: Request, context: Context) {
  try {
    const user = await requireLearner();
    const { path = [] } = await context.params;
    const [id, action] = path;
    if (path.length !== 2 || (action !== "playback" && action !== "quiz")) throw new AcademyError(404, "notFound");
    const body = await readAcademyJson(request, 8192);
    if (action === "playback") {
      const parsed = playbackRequest.safeParse(body);
      if (!parsed.success) throw new AcademyError(400, "invalidInput");
      return academyJson(await recordPlayback(user.id, id, parsed.data.revision, parsed.data));
    }
    const parsed = quizInput.safeParse(body);
    if (!parsed.success) throw new AcademyError(400, "invalidInput");
    return academyJson(await submitQuiz(user.id, id, parsed.data));
  } catch (error) {
    return academyError(error);
  }
}
