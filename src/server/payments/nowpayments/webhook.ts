import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  isLosslessNumber,
  parse,
  stringify,
  LosslessNumber,
} from "lossless-json";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { configuration, PaymentError, provider } from "./config";
import { object, paymentId, reference } from "./client";

export async function readBody(req: Request, max: number) {
  if (
    !/^application\/json(?:;|$)/i.test(req.headers.get("content-type") ?? "") ||
    !req.body
  )
    throw new PaymentError("invalid_json", 400);
  if (Number(req.headers.get("content-length")) > max)
    throw new PaymentError("too_large", 413);
  const reader = req.body.getReader(),
    chunks = [];
  let size = 0;
  while (true) {
    const r = await reader.read();
    if (r.done) break;
    size += r.value.length;
    if (size > max) {
      void reader.cancel();
      throw new PaymentError("too_large", 413);
    }
    chunks.push(r.value);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      Buffer.concat(chunks),
    );
  } catch {
    throw new PaymentError("invalid_json");
  }
}
function sort(x: unknown, depth = 0): unknown {
  if (depth > 32) throw new PaymentError("depth");
  if (isLosslessNumber(x))
    return new LosslessNumber(new Prisma.Decimal(x.value).toString());
  if (Array.isArray(x)) return x.map((v) => sort(v, depth + 1));
  if (!x || typeof x !== "object") return x;
  return Object.fromEntries(
    Object.entries(x)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => [k, sort(v, depth + 1)]),
  );
}
export function authenticate(raw: string, sig: string | null, secret: string) {
  if (!sig || !/^([a-f\d]{128})$/i.test(sig))
    throw new PaymentError("signature", 401);
  let p, canonical;
  try {
    p = object(parse(raw));
    canonical = stringify(sort(p))!;
  } catch {
    throw new PaymentError("invalid_json");
  }
  const digest = createHmac("sha512", secret).update(canonical).digest();
  if (!timingSafeEqual(digest, Buffer.from(sig, "hex")))
    throw new PaymentError("signature", 401);
  const id = paymentId(p.payment_id);
  if (
    typeof p.order_id !== "string" ||
    !/^[a-z0-9]{10,100}_[a-z0-9]{10,100}$/i.test(p.order_id) ||
    typeof p.payment_status !== "string" ||
    !/^[-\w]{1,64}$/.test(p.payment_status)
  )
    throw new PaymentError("invalid_event");
  return {
    id,
    ref: p.order_id,
    status: p.payment_status,
    fingerprint: createHash("sha256").update(canonical).digest("hex"),
  };
}
export async function enqueue(req: Request) {
  const signature = req.headers.get("x-nowpayments-sig");
  if (!signature || !/^[a-f\d]{128}$/i.test(signature))
    throw new PaymentError("signature", 401);
  const c = configuration();
  if (!c) throw new PaymentError("disabled", 503);
  const event = authenticate(await readBody(req, 65536), signature, c.secret);
  await prisma.$transaction(async (tx) => {
    const id = event.ref.split("_")[1];
    await tx.$queryRaw`SELECT id FROM "CheckoutAttempt" WHERE id=${id} FOR UPDATE`;
    const a = await tx.checkoutAttempt.findUnique({ where: { id } });
    if (
      !a ||
      a.environment !== c.environment ||
      a.provider !== provider ||
      reference(a) !== event.ref
    )
      throw new PaymentError("order", 404);
    const mismatch = a.providerId && a.providerId !== event.id;
    const entry = await tx.checkoutEvent.createMany({
      data: [
        {
          attemptId: id,
          kind: mismatch ? "ipn_conflict" : "ipn",
          detail: event.id + " " + event.status,
          fingerprint: event.fingerprint,
        },
      ],
      skipDuplicates: true,
    });
    if (!entry.count) return;
    // Never use webhook amounts, timestamps or statuses as proof. Wake the verifier.
    await tx.checkoutAttempt.update({
      where: { id },
      data: {
        providerId: a.providerId ?? event.id,
        review: mismatch ? "identity" : undefined,
        nextCheck: new Date(),
      },
    });
  });
}
