import { NextResponse } from "next/server";
import { ApiAuthError, requireAdmin } from "@/lib/server-auth";
import { academyJson, academyError, readAcademyJson } from "@/server/academy/http";
import { privateHeaders } from "@/server/academy/media";
import { AcademyError } from "@/server/academy/service";
import { placementAdmin } from "@/server/academy/placement-admin";
import { FormError } from "@/server/academy/placement-form";

export async function POST(request: Request) {
  try {
    const actor = await requireAdmin();
    return academyJson(await placementAdmin(actor.id, await readAcademyJson(request, 4 * 1024 * 1024)));
  } catch (e) {
    if (e instanceof FormError)
      return NextResponse.json({ code: e.code, fields: e.fields }, { status: 422, headers: privateHeaders });
    return academyError(
      e instanceof AcademyError || e instanceof ApiAuthError ? e : new AcademyError(500, "requestFailed"),
    );
  }
}
