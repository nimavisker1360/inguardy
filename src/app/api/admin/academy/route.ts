import { requireAdmin } from "@/lib/server-auth";
import { lessonInputSchema } from "@/lib/academy/content";
import { academyError, academyJson, readAcademyJson } from "@/server/academy/http";
import { AcademyError, listAdminLessons, saveAdminLesson } from "@/server/academy/service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();
    return academyJson(await listAdminLessons());
  } catch (error) {
    return academyError(error);
  }
}

export async function PUT(request: Request) {
  try {
    await requireAdmin();
    const input = lessonInputSchema.safeParse(await readAcademyJson(request, 1024 * 1024));
    if (!input.success) throw new AcademyError(400, "invalidInput");
    return academyJson(await saveAdminLesson(input.data));
  } catch (error) {
    return academyError(error);
  }
}
