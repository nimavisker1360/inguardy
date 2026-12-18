// Requires the local Next server built against this same disposable database, payments off.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { prisma } from "@/lib/prisma";
const origin = "http://127.0.0.1:37539";
const root = "/api/payments/nowpayments";
const admin = "/api/admin/payments/nowpayments";
async function request(
  path: string,
  status: number,
  cookie = "",
  body?: object,
  from = origin,
) {
  const response = await fetch(origin + path, {
    redirect: "manual",
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
    headers: { cookie, origin: from, "Content-Type": "application/json" },
  });
  assert.equal(response.status, status, path);
  return response;
}
async function login(role: "USER" | "ADMIN") {
  const id = randomUUID(),
    email = id + "@example.invalid",
    password = randomUUID();
  await prisma.user.create({
    data: {
      id,
      email,
      emailVerified: true,
      name: "Payment test",
      role,
      accounts: {
        create: {
          providerId: "credential",
          accountId: id,
          password: await hashPassword(password),
        },
      },
    },
  });
  const r = await request("/api/auth/sign-in/email", 200, "", {
    email,
    password,
  });
  const cookie = r.headers
    .getSetCookie()
    .find((x) => x.includes("session_token="))
    ?.split(";")[0];
  assert.ok(cookie);
  return { id, cookie };
}
async function main() {
  assert.equal(process.env.NP_TEST_DATABASE, process.env.DATABASE_URL);
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/np_isolated");
  assert.equal(url.search, "");
  assert.equal(process.env.BETTER_AUTH_URL, origin);
  await request(root + "/history", 401);
  await request(root + "/create", 401, "", {});
  await request(root + "/ipn", 401, "", {});
  await request(admin, 401);
  const customer = await login("USER"),
    manager = await login("ADMIN");
  const plan = await prisma.plan.findFirstOrThrow({
    where: { isTrial: false, isFree: false },
  });
  const order = await prisma.checkoutOrder.create({
    data: {
      userId: customer.id,
      planId: plan.id,
      planName: plan.name,
      durationDays: plan.durationDays,
      total: plan.priceUSDT,
      original: plan.priceUSDT,
      discount: 0,
      currency: "usd",
      attempts: {
        create: {
          environment: "sandbox",
          provider: "NOWPAYMENTS",
          network: "TRC20",
          payCurrency: "usdttrc20",
          fixedRate: true,
          status: "expired",
          nextCheck: null,
        },
      },
    },
    include: { attempts: true },
  });
  const id = order.attempts[0].id;
  await request(root + "/status/" + order.id, 401);
  await request(root + "/status/" + order.id, 404, manager.cookie);
  await request(
    root + "/create",
    403,
    customer.cookie,
    {},
    "https://evil.invalid",
  );
  await request(root + "/create", 503, customer.cookie, {
    planId: plan.id,
    billingPeriod: plan.durationDays,
    idempotencyKey: randomUUID(),
  });
  const status = await (
    await request(root + "/status/" + order.id, 200, customer.cookie)
  ).json();
  assert.equal(status.id, id);
  assert.ok(!("userId" in status) && !("providerId" in status));
  const history = await (
    await request(root + "/history", 200, customer.cookie)
  ).json();
  assert.equal(history.items.length, 1);
  await request(admin, 403, customer.cookie);
  await request(admin, 403, customer.cookie, { id, action: "recheck" });
  await request(admin, 400, manager.cookie, { id, action: "confirm" });
  await request(admin, 200, manager.cookie, { id, action: "review" });
  await request(admin + "?id=" + id, 200, manager.cookie);
  await request(
    admin + "?environment=sandbox&status=expired",
    200,
    manager.cookie,
  );
  const csv = await request(
    admin + "?csv=1&environment=sandbox",
    200,
    manager.cookie,
  );
  assert.ok((await csv.text()).includes(id));
  assert.ok(
    (await prisma.checkoutEvent.count({ where: { actorId: manager.id } })) >= 3,
  );
  await request("/premium", 200, customer.cookie);
  await request("/api/payments/my", 200, customer.cookie);
  await request("/api/admin/payments", 200, manager.cookie);
  console.log(
    "Next HTTP checks passed: auth, ownership, CSRF, history, admin audit, CSV, public disabled IPN, direct routes",
  );
}
main()
  .finally(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e instanceof Error ? e.message : "test failed");
    process.exitCode = 1;
  });
