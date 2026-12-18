import {batch,pipeline,manageVersion,publishingSettings,savePublishing} from "@/server/academy/pipeline";
import {settingsInput,batchInput,versionAction} from "@/lib/academy/publication";
import { importLessonFiles } from "@/server/academy/package";
import { overview, students } from "@/server/academy/reports";
import { catalogChange } from "@/server/academy/catalog";
import { z } from "zod";
import { requireAdmin } from "@/lib/server-auth";
import prisma from "@/lib/prisma";
import { courseSettingsSchema, draftSchema, reviewSchema } from "@/lib/academy/production";
import { academyError, academyJson, readAcademyJson } from "@/server/academy/http";
import { importProduction, importRequest } from "@/server/academy/import";
import { hlsFile } from "@/server/academy/managed";
import {
  adminCourses,
  changePublication,
  getDraft,
  listLibraryVideos,
  reviewVersion,
  saveCourseSettings,
  saveDraft,
} from "@/server/academy/managed-admin";
import { mediaResponse, resolveMedia } from "@/server/academy/media";
import { AcademyError } from "@/server/academy/service";
import {
  addChunk,
  chunkBytes,
  maxUploadBytes,
  rawBytes,
  saveAsset,
  startLibraryUpload,
  startUpload,
  uploadVersion,
} from "@/server/academy/version-media";
import { assetSchema } from "@/lib/academy/production";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ path?: string[] }> };
const rev = z.number().int().positive();

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new AcademyError(400, "invalidInput");
  return result.data;
}

export async function GET(request: Request, { params }: Context) {
  try {
    const admin = await requireAdmin();
    const { path = [] } = await params;
    const [kind, id, file] = path;
    if(path.length===2&&kind==="pipeline")return academyJson(await pipeline(id));
    if(path.length===2&&kind==="publishing")return academyJson(await publishingSettings(id));
    if (kind === "overview") return academyJson(await overview(new URL(request.url).searchParams));
    if (kind === "students") return academyJson(await students(new URL(request.url).searchParams));
    if (kind === "plans")
      return academyJson(await prisma.plan.findMany({ select: { slug: true, name: true } }));
    if (!path.length) return academyJson(await adminCourses());
    if (path.length === 1 && kind === "videos") return academyJson(await listLibraryVideos());
    if (path.length === 2 && kind === "lesson") return academyJson(await getDraft(id));
    if (path.length === 2 && kind === "upload") return academyJson(await uploadVersion(id, admin.id));
    if (path.length === 3 && kind === "preview") {
      const version = await prisma.academyVideoVersion.findFirst({ where: { id, state: "READY" } });
      if (!version) throw new AcademyError(404, "notFound");
      if (file === "captions" || file === "cover") {
        const asset = assetSchema.safeParse(version.assets).data?.[file];
        const resolved = asset ? await resolveMedia("managed/" + id + "/" + asset) : null;
        if (!resolved) throw new AcademyError(404, "notFound");
        return mediaResponse(request, resolved);
      }
      return await hlsFile(request, id, version.hls, file, null);
    }
    throw new AcademyError(404, "notFound");
  } catch (error) {
    return academyError(error);
  }
}

export const HEAD = GET;

export async function POST(request: Request, { params }: Context) {
  try {
    const admin = await requireAdmin();
    const { path = [] } = await params;
    const [kind, id, action] = path;
    if(path.length===2&&kind==="pipeline")return academyJson(await batch(id,parse(batchInput,await readAcademyJson(request,256*1024)),admin.id));
    if(path.length===2&&kind==="manage"){await manageVersion(id,parse(versionAction,await readAcademyJson(request,1024)),admin.id);return academyJson({ok:true});}
    if(path.length===2&&kind==="publishing")return academyJson(await savePublishing(id,parse(settingsInput,await readAcademyJson(request,8192)),admin.id));
    if (kind === "lesson" && path.length === 3 && (action === "files" || action === "answer-key"))
      return academyJson(
        await importLessonFiles(
          id,
          action === "answer-key",
          await readAcademyJson(request, 1024 * 1024),
          admin.id,
        ),
      );
    if (kind === "catalog" && path.length === 1)
      return academyJson(await catalogChange(admin.id, await readAcademyJson(request, 1024 * 1024)));
    if (path.length === 1 && kind === "import") {
      return academyJson(
        await importProduction(parse(importRequest, await readAcademyJson(request, 14 * 1024 * 1024))),
      );
    }
    if (path.length === 1 && kind === "videos") {
      const input = parse(
        z.object({
          id: z.uuid(),
          title: z.string().trim().min(1).max(160),
          size: z.number().int().min(1).max(maxUploadBytes),
        }),
        await readAcademyJson(request, 2048),
      );
      return academyJson(await startLibraryUpload(admin.id, input));
    }
    if (kind === "lesson" && path.length === 3 && action === "upload") {
      const input = parse(
        z.object({
          language: z
            .string()
            .regex(/^[a-z]{2}$/)
            .optional(),
          size: z.number().int().min(1).max(maxUploadBytes),
        }),
        await readAcademyJson(request, 2048),
      );
      return academyJson(await startUpload(id, admin.id, input.size, input.language));
    }
    if (kind === "lesson" && path.length === 3 && action === "publish") {
      const input = parse(
        z.object({ versionId: z.uuid().nullable(), revision: rev }),
        await readAcademyJson(request, 2048),
      );
      await changePublication(id, input.versionId, input.revision);
      return academyJson(await getDraft(id));
    }
    throw new AcademyError(404, "notFound");
  } catch (error) {
    return academyError(error);
  }
}

export async function PUT(request: Request, { params }: Context) {
  try {
    const admin = await requireAdmin();
    const { path = [] } = await params;
    const [kind, id, action] = path;
    if (path.length === 2 && kind === "upload") {
      const header = request.headers.get("upload-offset");
      if (!header || !/^\d+$/.test(header)) throw new AcademyError(400, "invalidInput");
      const offset = parse(z.number().int().nonnegative().max(maxUploadBytes), Number(header));
      return academyJson(await addChunk(id, admin.id, offset, await rawBytes(request, chunkBytes)));
    }
    if (path.length === 2 && kind === "lesson")
      return academyJson(
        await saveDraft(id, parse(draftSchema, await readAcademyJson(request, 2 * 1024 * 1024))),
      );
    if (path.length === 2 && kind === "course")
      return academyJson(
        await saveCourseSettings(
          id,
          parse(courseSettingsSchema, await readAcademyJson(request, 1024 * 1024)),
        ),
      );
    if (path.length === 3 && kind === "version" && action === "review") {
      const input = parse(
        z.object({ revision: rev, review: reviewSchema }),
        await readAcademyJson(request, 16000),
      );
      return academyJson(await reviewVersion(id, input.revision, input.review));
    }
    if (path.length === 3 && kind === "version" && (action === "cover" || action === "captions")) {
      return academyJson(await saveAsset(id, action, request));
    }
    throw new AcademyError(404, "notFound");
  } catch (error) {
    return academyError(error);
  }
}
