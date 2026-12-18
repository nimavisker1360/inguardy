import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/server-auth";
import { apiJson, handleApiError } from "@/lib/payments-api";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();

    const db = prisma as any;
    const [plansCount, freePlan] = await prisma.$transaction([
      db.plan.count(),
      db.plan.findFirst({
        where: { isFree: true, isActive: true },
        select: { id: true },
      }),
    ]);

    return apiJson({
      success: true,
      settings: {
        configured: {
          adminEmails: Boolean(process.env.ADMIN_EMAILS?.trim()),
          plans: plansCount > 0,
          smtp: Boolean(
            (process.env.CONTACT_SMTP_USER?.trim() ||
              process.env.SMTP_USER?.trim()) &&
            (process.env.CONTACT_SMTP_PASSWORD?.trim() ||
              process.env.CONTACT_SMTP_PASS?.trim() ||
              process.env.SMTP_PASS?.trim()),
          ),
          mailTestTo: Boolean(process.env.MAIL_TEST_TO?.trim()),
        },

        freePlanEnabled: Boolean(freePlan),

        warnings: [
          ...(!process.env.ADMIN_EMAILS?.trim()
            ? ["ADMIN_EMAILS is missing"]
            : []),
          ...(plansCount === 0 ? ["Plans are missing"] : []),
        ],
      },
    });
  } catch (error) {
    return handleApiError(error, "Failed to load admin settings");
  }
}
