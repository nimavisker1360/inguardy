import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getConfiguredSiteUrl } from "@/lib/deployment-url";
import { normalizeLogin, removedDomain } from "@/lib/login-policy";
import { apiJson, apiError, handleApiError } from "@/lib/payments-api";
import prisma from "@/lib/prisma";
import {
  requireAdmin,
  isAdminUser,
  isAdminPanelOnlyUser,
} from "@/lib/server-auth";

const target = {
  id: z.string().min(1).max(256),
  email: z.string().trim().min(3).max(320).transform(normalizeLogin),
};
const command = z.discriminatedUnion("action", [
  z.strictObject({ ...target, action: z.literal("block") }),
  z.strictObject({ ...target, action: z.literal("unblock") }),
  z.strictObject({
    ...target,
    action: z.literal("delete"),
    confirmation: target.email,
    expectedBlocked: z.boolean(),
  }),
]);

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    if (
      request.headers.get("origin") !==
        new URL(getConfiguredSiteUrl()).origin ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      return apiError("Invalid request origin or content type.", 403);
    const parsed = command.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return apiError("Invalid sign-in action.");
    const input = parsed.data;
    const { id, email, action } = input;
    if (input.action === "delete" && input.confirmation !== email)
      return apiError("The email confirmation does not match.");
    if (id === admin.id || normalizeLogin(admin.email) === email)
      return apiError("Your own account is protected.", 403);

    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${email}, 91))`;
      const existing = await tx.blockedEmail.findUnique({ where: { email } });
      if (action === "unblock") {
        if (!existing || existing.userId !== id)
          return apiError("This block has changed. Refresh the list.", 409);
        await tx.blockedEmail.delete({ where: { email } });
      } else {
        // Serialize changes against session creation and re-check the selected identity under lock.
        const users = await tx.$queryRaw<
          Array<{ id: string; email: string; role: string }>
        >`
      SELECT id,email,role FROM "User" WHERE lower(btrim(email))=${email} AND "loginDeletedAt" IS NULL ORDER BY id FOR UPDATE`;
        const user = users[0];
        if (
          users.length !== 1 ||
          user?.id !== id ||
          normalizeLogin(user.email) !== email
        )
          return apiError(
            "The email no longer identifies a single matching user. Refresh the list.",
            409,
          );
        if (isAdminUser(user) || isAdminPanelOnlyUser(user))
          return apiError("Administrator accounts are protected.", 403);
        if (
          (existing && (existing.userId !== id || action === "block")) ||
          (input.action === "delete" && input.expectedBlocked !== !!existing)
        )
          return apiError(
            "The email block has changed. Refresh the list.",
            409,
          );
        // Deleting a login never adds or removes an email block.
        if (input.action === "block")
          await tx.blockedEmail.create({
            data: { email, userId: id, adminId: admin.id },
          });

        // Rotate tokens as well as expiring the sessions so an in-flight refresh cannot restore access.
        const sessions = await tx.session.findMany({
          where: { userId: id },
          select: { id: true },
        });
        const expired = new Date(0);
        for (const session of sessions)
          await tx.session.updateMany({
            where: { id: session.id, userId: id },
            data: { token: randomUUID(), expiresAt: expired },
          });
        const identifiers = [
          "email-verification",
          "sign-in",
          "forget-password",
          "change-email",
        ].map((t) => t + "-otp-" + email);
        await tx.verification.updateMany({
          where: {
            OR: [
              { identifier: { in: identifiers, mode: "insensitive" } },
              { value: id, identifier: { startsWith: "reset-password:" } },
            ],
          },
          data: { expiresAt: expired },
        });
        if (input.action === "delete") {
          await tx.account.updateMany({
            where: { userId: id },
            data: {
              accountId: randomUUID(),
              providerId: "removed",
              password: null,
              accessToken: null,
              refreshToken: null,
              idToken: null,
              scope: null,
              accessTokenExpiresAt: null,
              refreshTokenExpiresAt: null,
            },
          });
          await tx.journalConnection.updateMany({
            where: { userId: id },
            data: { isActive: false },
          });
          await tx.user.update({
            where: { id },
            data: {
              name: "Deleted user",
              email: randomUUID() + removedDomain,
              emailVerified: false,
              image: null,
              loginDeletedAt: new Date(),
            },
          });
        }
      }
      const note =
        input.action === "delete"
          ? "Login deleted. Address " + (existing ? "remains blocked." : "released.")
          : action === "block"
            ? "Email blocked. Sessions revoked."
            : "Email unblocked.";
      await tx.adminNote.create({
        data: { userId: id, adminId: admin.id, note },
      });
      return apiJson({ success: true });
    });
  } catch (error) {
    return handleApiError(error, "Could not change sign-in access.");
  }
}
