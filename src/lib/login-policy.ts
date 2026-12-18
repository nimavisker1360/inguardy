import { APIError } from "better-auth/api";
import prisma from "@/lib/prisma";

export const removedDomain = "@removed.inguardy.invalid";

export function normalizeLogin(email: string) {
  return email.trim().toLowerCase();
}

function deny() {
  throw new APIError("FORBIDDEN", {
    message: "Sign-in is unavailable for this account.",
  });
}

export async function checkLoginEmail(input: unknown) {
  if (typeof input !== "string") return;
  const email = normalizeLogin(input);
  if (
    email.endsWith(removedDomain) ||
    (await prisma.blockedEmail.findUnique({
      where: { email },
      select: { email: true },
    }))
  )
    deny();
}

export async function checkSessionUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, loginDeletedAt: true },
  });
  if (!user || user.loginDeletedAt) return deny();
  await checkLoginEmail(user.email);
}
