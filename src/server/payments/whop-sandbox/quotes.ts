import prisma from "@/lib/prisma";
import { options } from "./api";

import { prices } from "../whop-core";
export async function quotes() {
  const plans = await prisma.plan.findMany({
    where: { isActive: true, slug: { in: options.map((o) => o.slug) } },
    select: { slug: true, tier: true, durationDays: true, priceUSDT: true },
  });
  return options.flatMap((o) => {
    const p = plans.find(
      (x) =>
        x.slug === o.slug && x.durationDays === o.days && x.tier === o.tier,
    );
    if (p && !p.priceUSDT.eq(prices[o.tier][o.days])) return [];
    return p ? [{ ...o, price: Number(p.priceUSDT) }] : [];
  });
}
