import { readFile } from "node:fs/promises";
import { join } from "node:path";
import prisma from "@/lib/prisma";
import { getCurrentUserId, unauthorizedResponse } from "@/lib/server-auth";
import { requireActiveSubscription, subscriptionAccessResponse } from "@/lib/subscription";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const userId = await getCurrentUserId();
  if (!userId) return unauthorizedResponse();

  try {
    await requireActiveSubscription();
  } catch (error) {
    const denied = subscriptionAccessResponse(error);
    if (denied) return denied;
    throw error;
  }

  const { path } = await params;
  if (
    path.length !== 3 ||
    !path.every(part => /^[\w.-]+$/.test(part) && part !== "." && part !== "..") ||
    !path[2].endsWith(".png")
  ) {
    return new Response(null, { status: 404 });
  }

  const screenshot = await prisma.tradeScreenshot.findFirst({
    where: { userId, url: `/journal_screenshots/${path.join("/")}` },
    select: { id: true },
  });
  if (!screenshot) return new Response(null, { status: 404 });

  try {
    const bytes = await readFile(join(process.cwd(), "public", "journal_screenshots", ...path));
    return new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return new Response(null, { status: 404 });
    }
    throw error;
  }
}
