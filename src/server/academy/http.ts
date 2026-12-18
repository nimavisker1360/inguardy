import { NextResponse } from "next/server";
import { ApiAuthError, isAdminPanelOnlyUser, requireUser } from "@/lib/server-auth";
import { requireActiveSubscription, SubscriptionAccessError } from "@/lib/subscription";
import { privateHeaders } from "./media";
import { AcademyError } from "./service";

export async function requireLearner(managed = false) {
  const user = await requireUser();
  if (isAdminPanelOnlyUser(user)) throw new AcademyError(403, "forbidden");
  if (!managed) await requireActiveSubscription();
  return user;
}

export function academyJson(data: unknown) {
  return NextResponse.json(data, { headers: privateHeaders });
}

export function academyError(error: unknown) {
  if (error instanceof AcademyError) {
    return NextResponse.json({ code: error.code }, { status: error.status, headers: privateHeaders });
  }
  if (error instanceof ApiAuthError || error instanceof SubscriptionAccessError) {
    return NextResponse.json(
      { code: error.status === 401 ? "unauthorized" : "forbidden" },
      { status: error.status, headers: privateHeaders },
    );
  }
  console.error("Academy request failed", error);
  return NextResponse.json({ code: "requestFailed" }, { status: 500, headers: privateHeaders });
}

export async function readAcademyJson(request: Request, limit: number): Promise<unknown> {
  if (
    request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json" ||
    !request.body
  ) {
    throw new AcademyError(400, "invalidInput");
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let body = "";
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new AcademyError(413, "invalidInput");
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } catch (error) {
    if (error instanceof AcademyError) throw error;
    throw new AcademyError(400, "invalidInput");
  } finally {
    reader.releaseLock();
  }
}
