import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import prisma from "@/lib/prisma";
import {
  getConfiguredSiteUrl,
  PRODUCTION_SITE_URL,
} from "@/lib/deployment-url";
import { account, client } from "./catalog";
import { PaymentError } from "../nowpayments/config";

const when = z
  .string()
  .datetime()
  .refine((t) => Date.parse(t) <= Date.now());
const config = z
  .object({
    account: z.literal(account),
    endpoint: z.literal(PRODUCTION_SITE_URL + "/api/webhooks/whop"),
    webhookConfirmedAt: when.optional(),
    checkoutCardObservedAt: when.optional(),
    labRun: z
      .object({ at: when, build: z.string().min(1) })
      .strict()
      .optional(),
    testerDigest: z.string().regex(/^[a-f0-9]{64}$/),
    // May only be provisioned out of band. No checkout URL or provisioning capability here.
    variant: z
      .object({
        id: z.string().regex(/^plan_[a-zA-Z0-9]+$/),
        product: z.string().regex(/^prod_[a-zA-Z0-9]+$/),
      })
      .strict()
      .optional(),
  })
  .strict();
export async function evidence() {
  if (getConfiguredSiteUrl() !== PRODUCTION_SITE_URL) return null;
  try {
    const raw = await readFile("/etc/inguardy/whop-preflight.json", "utf8");
    const result = config.parse(JSON.parse(raw));
    if (result.labRun) {
      const dir = process.env.NEXT_BUILD_DIR;
      if (
        !dir ||
        !/^\.next[-a-z0-9]*$/i.test(dir) ||
        (await readFile(dir + "/BUILD_ID", "utf8")).trim() !==
          result.labRun.build
      )
        delete result.labRun;
    }
    return result;
  } catch {
    return null;
  }
}
export function isTester(
  user: {
    id: string;
    email: string;
    emailVerified: boolean;
    loginDeletedAt: Date | null;
  } | null,
  digest?: string,
) {
  return (
    !!user &&
    user.emailVerified &&
    !user.loginDeletedAt &&
    !!digest &&
    createHash("sha256")
      .update(user.id + "\n" + user.email.trim().toLowerCase())
      .digest("hex") === digest
  );
}

export const proposal = {
  title: "Inguardy Production Test",
  billing_type: "one_time",
  initial_price: 1,
  currency: "usd",
  visibility: "hidden",
  stock: 1,
  unlimited_stock: false,
  allow_multiple_quantity: false,
} as const;

export function matchesTrial(
  v: Record<string, unknown>,
  expected: { id: string; product: string },
) {
  const due = v.initial_price_due as
    | { amount?: string; currency?: string }
    | undefined;
  return (
    v.id === expected.id &&
    (v.account as { id?: string })?.id === account &&
    (v.product as { id?: string })?.id === expected.product &&
    Object.entries(proposal).every(([key, value]) => v[key] === value) &&
    due?.currency === "usd" &&
    Number(due.amount) === 1 &&
    !v.trial_period_days &&
    !v.renewal_price &&
    !v.billing_period &&
    !v.split_pay_required_payments
  );
}
// Only a preview. A hidden Whop link can be forwarded. Never issue a bearer link
// until the provider can enforce buyer restrictions and the live test is approved.
export async function preflight(userId: string) {
  const policy = await evidence();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      emailVerified: true,
      loginDeletedAt: true,
    },
  });
  if (!policy || !isTester(user, policy.testerDigest))
    throw new PaymentError("missing", 404);
  let variantStatus = "not_created";
  if (policy.variant) {
    const existing = await prisma.plan.count({
      where: {
        OR: [
          { whopVariant: policy.variant.id },
          { whopProduct: policy.variant.product },
        ],
      },
    });
    if (existing) throw new PaymentError("conflicting_product", 409);
    const live = await client().plans.retrieve({ id: policy.variant.id });
    variantStatus = matchesTrial({ ...live }, policy.variant)
      ? "validated"
      : "mismatch";
  }
  return {
    proposal,
    variantStatus,
    checkoutEnabled: false,
    access: "preview_only",
    environment: "production",
  };
}
