// Run with node --import tsx scripts/sandbox-concurrency.cjs. No provider credentials or network.
const { fork } = require("node:child_process");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const assert = require("node:assert/strict");
const {
  SandboxStore,
} = require("../src/server/payments/whop-sandbox/store.ts");
const { simulate } = require("../src/server/payments/whop-sandbox/simulate.ts");
const { options } = require("../src/server/payments/whop-sandbox/api.ts");
const plans = options.map((p, i) => ({
  ...p,
  price: [49, 129, 239, 419, 149, 399, 749, 1299][i],
}));
const plan = plans.find((p) => p.slug === "FULL_PATH_30D"),
  user = "isolated",
  payment = "pay_shared";
if (process.send) {
  const db = new SandboxStore(process.argv[2]);
  process.on("message", ({ action, booking, n }) => {
    if (action === "quit") {
      db.close();
      process.disconnect();
      return;
    }
    try {
      if (action === "reserve") {
        try {
          process.send({ booking: db.reserve(user, plan) });
        } catch (e) {
          if (!/busy|locked/i.test(e.message)) throw e;
          process.send({ blocked: true });
        }
        return;
      }
      const d = {
        id: action === "replay" ? "event-0" : "event-" + n,
        kind: "payment.succeeded",
        payment,
      };
      const acquired = db.claim(d);
      if (acquired) {
        const q = db.selectedLaunch(user, booking.id);
        db.linkEvent(d.id, q.id);
        db.apply(d.id, q, {
          payment,
          variant: q.variant,
          buyer: user,
          status: "paid",
          paidAt: Date.now(),
          refund: 0,
        });
      }
      process.send({ acquired });
    } catch (e) {
      process.send({ failure: e.message });
    }
  });
  process.send({ ready: true });
} else {
  const listen = (c) =>
    new Promise((resolve, reject) => {
      const done = (reply) => {
        c.off("exit", exit);
        if (reply.failure) reject(Error(reply.failure));
        else resolve(reply);
      };
      const exit = () => reject(Error("unexpected worker exit"));
      c.once("exit", exit);
      c.once("message", done);
    });
  async function run() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "inguardy-qa-"));
    const filename = path.join(dir, "trial.sqlite");
    const db = new SandboxStore(filename),
      workers = [];
    try {
      db.enable(user, true, "qa");
      simulate(db, user, "qa", plans, "COACH_30D", "Successful Payment");
      const ready = Array.from({ length: 5 }, () => {
        const child = fork(__filename, [filename], {
          execArgv: ["--import", "tsx"],
          silent: true,
        });
        workers.push(child);
        return listen(child);
      });
      await Promise.all(ready);
      const step = (action, booking) =>
        Promise.all(
          workers.map((child, n) => {
            const response = listen(child);
            child.send({ action, booking, n });
            return response;
          }),
        );
      const winners = (await step("reserve")).filter((x) => x.booking);
      assert.equal(winners.length, 1);
      const { booking } = winners[0];
      assert.equal(booking.credit, 4900);
      db.complete(
        user,
        plan,
        { id: booking.id, session: "ch_shared", variant: plan.variant },
        booking.credit,
      );
      await step("settle", booking);
      await step("replay", booking);
      await step("replay", booking);
      const counts = db.auditCounts(booking.id);
      assert.deepEqual(counts, {
        payments: 1,
        grants: 1,
        confirmations: 1,
        sources: 1,
        spent: 4900,
        duplicates: 10,
      });
      assert.equal(db.summary(user).remainingDays, 30);
      assert.equal(db.summary(user).current.tier, "FULL_PATH");
      assert.equal(db.timeline(user).length, 2);
      console.log(
        "PASS 5 concurrent checkouts, 5 event IDs, 10 replays",
        counts,
      );
    } finally {
      await Promise.all(
        workers.map(
          (c) =>
            new Promise((resolve) => {
              if (!c.connected) {
                resolve();
                return;
              }
              c.once("exit", resolve);
              c.send({ action: "quit" });
            }),
        ),
      );
      db.close();
      for (const suffix of ["", "-wal", "-shm"])
        if (fs.existsSync(filename + suffix)) fs.unlinkSync(filename + suffix);
      fs.rmdirSync(dir);
    }
  }
  run().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
