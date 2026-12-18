import {spent,rollingReset} from "./credits"
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { features } from "@/lib/billing";
import { validZone, type Usage } from "@/lib/display-time";
import { windowAt } from "./daily-quota";
const cap = z.number().int().min(1).max(2147483647).nullable();
export const aiRules = z.partialRecord(
  z.enum(features),
  z
    .strictObject({
      enabled: z.boolean(),
      unlimited: z.boolean(),
      daily: cap,
      monthly: cap,
      zone: z.string().refine(validZone),
      mode: z.enum(["fixed", "rolling"]),
    })
    .refine((v) => !v.enabled || v.unlimited || !!(v.daily || v.monthly)),
);
export type Rules = z.infer<typeof aiRules>;
export async function featureUsage(
  tx: Prisma.TransactionClient,
  userId: string,
  feature: string,
  rule: NonNullable<Rules[keyof Rules]>,
  base: Usage,
) {
  const w = await windowAt(tx, rule.zone);
  const rolling = rule.mode === "rolling";
  const from = rolling ? new Date(+w.now - 86400000) : w.dayStart;
  const usedToday=await spent(tx,userId,from,feature)
  const usedThisMonth=await spent(tx,userId,w.monthStart,feature)
  const next=rolling?await rollingReset(tx,userId,from,usedToday,rule.daily??0,feature):w.tomorrow
  const month =
    !!rule.monthly &&
    (!rule.daily ||
      rule.monthly - usedThisMonth <= rule.daily - usedToday ||
      usedThisMonth >= rule.monthly);
  const limit =
    rule.enabled && !rule.unlimited
      ? ((month ? rule.monthly : rule.daily) ?? 0)
      : 0;
  const used = month ? usedThisMonth : usedToday;
  const reset = month ? w.nextMonth : next;
  const value: Usage = {
    ...base,
    period: month ? "monthly" : rolling ? "rolling" : "day",
    used,
    usedToday,
    usedThisMonth,
    timezone: rule.zone,
    dailyLimit: rule.daily,
    monthlyLimit: rule.monthly,
    isUnlimited: rule.enabled && rule.unlimited,
    limit,
    remaining: Math.max(0, limit - used),
    resetAt: limit && reset ? reset.toISOString() : null,
    canUpgrade: false,
    serverTime: w.now.toISOString(),
  };
  return value;
}

