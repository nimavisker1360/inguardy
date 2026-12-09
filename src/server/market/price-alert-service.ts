import { Prisma } from "@prisma/client";
import { sendTransactionalEmail } from "@/lib/mail-core";
import { PRICE_ALERTS_PATH, currencyPair, formatPriceAlertTarget, isPriceAlertSymbol } from "@/lib/price-alerts";
import { prisma } from "@/lib/prisma";
import { subscribedUserWhere } from "@/lib/subscription-policy";
import { MINUTE, findPriceAlertMatch, readPriceAlertBars, readPriceAlertTicks } from "./price-alert-feed";

export async function monitorCurrencyPriceAlerts(lastScan: Map<string, number>) {
  const pending = await prisma.priceAlert.findMany({
    where: { triggeredAt: null, user: subscribedUserWhere() },
    select: { id: true, symbol: true, targetPrice: true, upperPrice: true, createdAt: true },
  });

  const bySymbol = new Map<string, typeof pending>();
  for (const alert of pending) {
    if (!isPriceAlertSymbol(alert.symbol)) continue;
    const alerts = bySymbol.get(alert.symbol);
    if (alerts) alerts.push(alert);
    else bySymbol.set(alert.symbol, [alert]);
  }
  for (const symbol of lastScan.keys()) {
    if (!bySymbol.has(symbol)) lastScan.delete(symbol);
  }

  const now = Date.now();
  let triggered = 0;
  await Promise.all(Array.from(bySymbol, async ([symbol, alerts]) => {
    try {
      const since = lastScan.get(symbol);
      const minutes = since === undefined ? 300 : Math.min(300, Math.ceil((now - since) / MINUTE) + 3);
      const hasNewAlerts = alerts.some(alert => now - alert.createdAt.getTime() < 2 * MINUTE);
      const [bars, ticks] = await Promise.all([
        readPriceAlertBars(symbol, now, minutes),
        hasNewAlerts ? readPriceAlertTicks(symbol, now).catch(error => {
          console.warn(`Price alert ticks unavailable for ${symbol}`, error);
          return [];
        }) : [],
      ]);
      bars.sort((a, b) => a.startedAt - b.startedAt);

      const triggeredAt = new Date();
      for (const alert of alerts) {
        const matchedAt = findPriceAlertMatch(alert, bars, ticks);
        if (!matchedAt) continue;
        // The alert row is also the persistent notification. Only one monitor can fire it.
        const { count } = await prisma.priceAlert.updateMany({
          where: { id: alert.id, triggeredAt: null, user: subscribedUserWhere() },
          data: { triggeredAt, matchedAt },
        });
        triggered += count;
      }
      if (bars.length) lastScan.set(symbol, now);
    } catch (error) {
      console.warn(`Price alert check failed for ${symbol}`, error);
    }
  }));
  return triggered;
}

export async function dispatchCurrencyPriceAlertEmails() {
  const now = new Date();
  const due = {
    triggeredAt: { not: null }, emailEnabled: true, emailSentAt: null, emailAttempts: { lt: 5 },
    OR: [{ emailRetryAt: null }, { emailRetryAt: { lte: now } }],
    user: { ...subscribedUserWhere(now), emailVerified: true },
  } satisfies Prisma.PriceAlertWhereInput;
  const alerts = await prisma.priceAlert.findMany({
    where: due, orderBy: { triggeredAt: "asc" }, take: 10,
    include: { user: { select: { email: true } } },
  });

  await Promise.all(alerts.map(async alert => {
    const lease = new Date(Date.now() + 5 * MINUTE);
    const claimed = await prisma.priceAlert.updateMany({
      where: { ...due, id: alert.id, user: { ...subscribedUserWhere(), emailVerified: true, email: alert.user.email } },
      data: { emailRetryAt: lease, emailAttempts: { increment: 1 } },
    });
    if (!claimed.count) return;

    const pair = currencyPair(alert.symbol);
    const target = formatPriceAlertTarget(alert.targetPrice.toFixed(), alert.upperPrice?.toFixed() ?? null);
    const link = `https://inguardy.com${PRICE_ALERTS_PATH}#${alert.id}`;
    const message = `${pair} reached your price alert at ${target}.`;
    try {
      await sendTransactionalEmail({
        to: alert.user.email,
        subject: `Inguardy price alert · ${pair}`,
        html: `<p>${message}</p><p><a href="${link}">View price alert in Inguardy</a></p>`,
        text: `${message}\n\nView price alert in Inguardy: ${link}`,
      });
    } catch {
      console.warn(`Price alert email delivery failed (attempt ${alert.emailAttempts + 1})`);
      const nextAttempt = new Date(Date.now() + 2 ** (alert.emailAttempts + 1) * MINUTE);
      await prisma.priceAlert.updateMany({ where: { id: alert.id, emailRetryAt: lease }, data: { emailRetryAt: nextAttempt } });
      return;
    }

    await prisma.priceAlert.updateMany({ where: { id: alert.id, emailRetryAt: lease }, data: { emailSentAt: new Date(), emailRetryAt: null } });
  }));
}
