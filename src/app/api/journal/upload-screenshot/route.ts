import { boundedForm, chartFile, storeChart, InvalidChart } from "@/server/private-chart";
import { NextResponse } from "next/server";
import { resolveJournalIngestionUserId } from "@/lib/journal/prisma-trades";
import { assertUserCanUseJournal, JournalSubscriptionError } from "@/server/mt5/subscription-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_STAGES = new Set(["START", "END", "TEST"]);
function sanitizePart(value: FormDataEntryValue | null) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^A-Za-z0-9_.-]/g, "") || "unknown";
}

function jsonError(error: string, status: number) {
  return NextResponse.json({ success: false, error }, { status });
}

export async function POST(request: Request) {
  const expectedSecret = process.env.JOURNAL_UPLOAD_SECRET;
  const providedSecret = request.headers.get("x-journal-upload-secret");

  if (!expectedSecret || providedSecret !== expectedSecret) {
    return jsonError("Unauthorized", 401);
  }

  try {
    const userId = await resolveJournalIngestionUserId();
    await assertUserCanUseJournal(userId);
    const formData = await boundedForm(request);
    const file = formData.get("file");
    const stage = sanitizePart(formData.get("stage")).toUpperCase();

    if (!ALLOWED_STAGES.has(stage)) {
      return jsonError("Invalid stage", 400);
    }

    if (!(file instanceof File)) {
      return jsonError("Screenshot file is required", 400);
    }

    const url = await storeChart(userId, await chartFile(file));
    return NextResponse.json({ success:true, url, pathname:url });
  } catch (error) {
    if(error instanceof InvalidChart) return jsonError(error.message,400);
    if (error instanceof JournalSubscriptionError) {
      return jsonError(error.message, error.status);
    }
    return jsonError("Failed to upload screenshot", 500);
  }
}
