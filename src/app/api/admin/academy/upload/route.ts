import { z } from "zod";
import { requireAdmin } from "@/lib/server-auth";
import { academyError, academyJson, readAcademyJson } from "@/server/academy/http";
import { beginDirectUpload, directKinds, directUploadInput, finishDirectUpload, readUploadChunk, saveDirectChunk } from "@/server/academy/direct-upload";
import { AcademyError } from "@/server/academy/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const commit = z.object({ id: z.uuid() });
const chunk = z.object({ id: z.uuid(), kind: z.enum(directKinds), offset: z.string().regex(/^\d+$/).transform(Number)
  .pipe(z.number().int().min(0).max(1536 * 1024 * 1024)) });

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await readAcademyJson(request, 4096);
    const input = directUploadInput.safeParse(body);
    if (input.success) return academyJson(await beginDirectUpload(input.data, admin.id));
    if (body && typeof body === "object" && "finish" in body && body.finish === true) {
      const completed = commit.safeParse(body);
      if (completed.success) return academyJson(await finishDirectUpload(completed.data.id, admin.id));
    }
    throw new AcademyError(400, "invalidInput");
  } catch (error) { return academyError(error); }
}

export async function PUT(request: Request) {
  try {
    const admin = await requireAdmin();
    const input = chunk.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!input.success) throw new AcademyError(400, "invalidInput");
    const { id, kind, offset } = input.data;
    return academyJson(await saveDirectChunk(id, admin.id, kind, offset, await readUploadChunk(request)));
  } catch (error) { return academyError(error); }
}

