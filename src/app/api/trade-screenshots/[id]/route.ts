
import { prisma } from "@/lib/prisma";
import { apiResponse } from "@/lib/journal/api-utils";
import { getCurrentUserId, unauthorizedResponse } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const userId = await getCurrentUserId();

    if (!userId) {
      return unauthorizedResponse();
    }

    const { id } = await context.params;

    const {count}=await prisma.tradeScreenshot.deleteMany({
      where: { id, userId },
    });

    if(!count) return apiResponse({success:false,message:"Screenshot not found"},404);
    return apiResponse({ success: true });
  } catch {
    return apiResponse(
      { success: false, message: "Failed to delete screenshot metadata" },
      500
    );
  }
}
