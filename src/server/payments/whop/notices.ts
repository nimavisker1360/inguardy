import prisma from "@/lib/prisma";
import { day } from "@/lib/billing";
import { noticeText } from "@/lib/billing-notices";
import { sendTransactionalEmail } from "@/lib/mail-core";
import { validZone } from "@/lib/display-time";
import { provider } from "./catalog";
export async function reminders(now = new Date()) {
  const list = await prisma.subscription.findMany({
    where: {
      status: { in: ["ACTIVE", "EXPIRED"] },
      checkoutOrder: { is: { winner: { is: { provider } } } },
      expiresAt: { gte: new Date(+now - day), lte: new Date(+now + 8 * day) },
    },
    include: { user: { select: { timePreference: true } } },
  });
  for (const s of list) {
    const next = await prisma.subscription.findFirst({
      where: {
        userId: s.userId,
        status: { in: ["ACTIVE", "MANUAL"] },
        expiresAt: { gt: s.expiresAt },
        startedAt: { lte: new Date(Math.max(+s.expiresAt, +now)) },
      },
    });
    if (next) continue;
    const zone = s.user.timePreference?.zone;
    const timeZone = validZone(zone) ? zone : "UTC";
    const fmt = new Intl.DateTimeFormat("sv-SE", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const days =
      (Date.parse(fmt.format(s.expiresAt)) - Date.parse(fmt.format(now))) / day;
    const kind = now >= s.expiresAt ? "expired" : String(days);
    if (!["7", "3", "1", "expired"].includes(kind)) continue;
    const hour = Number(
      new Intl.DateTimeFormat("en-GB", {
        timeZone,
        hour: "2-digit",
        hourCycle: "h23",
      }).format(now),
    );
    if (kind !== "expired" && hour < 9) continue;
    await prisma.billingNotice.createMany({
      data: [
        {
          id: s.id + ":" + s.expiresAt.toISOString() + ":" + kind,
          kind,
          userId: s.userId,
          dueAt: now,
        },
      ],
      skipDuplicates: true,
    });
  }
}
export const billingKinds = [
  "paid",
  "activated",
  "renewed",
  "failed",
  "refunded",
  "expired",
] as const;
export function billingEmail(kind: string) {
  const en = noticeText(kind),
    fa = noticeText(kind, true);
  const subject = "Inguardy · " + en;
  const url = "https://inguardy.com/premium";
  const action = ["expired", "7", "3", "1"].includes(kind)
    ? "Renew now · تمدید اشتراک"
    : "View billing · مشاهده صورتحساب";
  const escape = (value: string) =>
    value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  return {
    subject,
    text: subject + " · " + fa + " " + url,
    html:
      '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px"><strong>Inguardy</strong><h2>' +
      escape(en) +
      '</h2><p lang="fa" dir="rtl">' +
      escape(fa) +
      '</p><a href="' +
      url +
      '">' +
      action +
      "</a></div>",
  };
}
export async function deliver(send = sendTransactionalEmail) {
  const due = await prisma.billingNotice.findMany({
    where: { dueAt: { lte: new Date() }, mail: "queued" },
    orderBy: { dueAt: "asc" },
    take: 50,
  });
  for (const n of due) {
    if (
      !(
        await prisma.billingNotice.updateMany({
          where: { id: n.id, mail: "queued" },
          data: { mail: "sending" },
        })
      ).count
    )
      continue;
    let mail = "sent";
    try {
      const user = await prisma.user.findUniqueOrThrow({
        where: { id: n.userId },
        select: { email: true },
      });
      const result = await send({ to: user.email, ...billingEmail(n.kind) });
      if (result.statusCode < 200 || result.statusCode >= 300)
        throw Error("Mail not accepted");
    } catch {
      mail = "delivery_review";
    }
    await prisma.billingNotice.update({ where: { id: n.id }, data: { mail } });
  }
}
