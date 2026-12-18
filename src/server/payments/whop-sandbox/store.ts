import type { Details } from "@/lib/receipt-details";
import { randomUUID } from "node:crypto";
import { mkdirSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { missingRefund } from "@/lib/sandbox-scenarios";
import { prorate, nextPeriod, refundCursor } from "../whop-core";
import { day } from "@/lib/billing";
import { SandboxError, settings, type Quote } from "./api";

// node:sqlite is built into the deployment runtime (Node 22.23).
// The project's Node 20 typings predate this module.
type Value = number | string | null;
interface Database {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...args: Value[]): { changes: number | bigint };
    get(...args: Value[]): unknown;
    all(...args: Value[]): unknown[];
  };
  close(): void;
}
export type Delivery = {
  id: string;
  kind: string;
  refundReference?: string | null;
  payment: string;
  resolution?: string | null;
};
export type Receipt = {
  payment: string;
  variant: string;
  buyer: string;
  status:
    | "failed"
    | "paid"
    | "refunded"
    | "partial"
    | "declined"
    | "cancelled"
    | "disputed"
    | "insufficient";
  refundReference?: string | null;
  paidAt: number | null;
  refund: number;
  tax?: number | null;
  total?: number;
  metadata?: Pick<Details, "local" | "inclusive"> | null;
  resolution?: string | null;
};
type Launch = {
  id: string;
  session: string;
  variant: string;
  price: number;
  days: number;
  tier: string;
  created: number;
};
export class SandboxStore {
  private db: Database;
  constructor(path: string) {
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite") as {
      DatabaseSync: new (path: string) => Database;
    };
    this.db = new DatabaseSync(path);
    this.db.exec(`
    PRAGMA busy_timeout=3000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS launches(
      id TEXT PRIMARY KEY, session TEXT NOT NULL UNIQUE, variant TEXT NOT NULL, tier TEXT NOT NULL,
      days INTEGER NOT NULL, price REAL NOT NULL, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS receipts(
      payment TEXT PRIMARY KEY, variant TEXT NOT NULL, tier TEXT NOT NULL, days INTEGER NOT NULL,
      price REAL NOT NULL, buyer TEXT NOT NULL, status TEXT NOT NULL, refund INTEGER NOT NULL,
      started INTEGER, expires INTEGER, updated INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS terms ON receipts(buyer,tier,expires);
    CREATE TABLE IF NOT EXISTS deliveries(
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, payment TEXT NOT NULL, received INTEGER NOT NULL,
      state TEXT NOT NULL, error TEXT
    );
    CREATE TABLE IF NOT EXISTS diagnostics(
      name TEXT PRIMARY KEY, detail TEXT NOT NULL, updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS testers(
      launch TEXT PRIMARY KEY REFERENCES launches(id), owner TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS receipt_launches(
      payment TEXT PRIMARY KEY REFERENCES receipts(payment), launch TEXT NOT NULL REFERENCES launches(id)
    );
    CREATE TABLE IF NOT EXISTS profiles(
      handle TEXT PRIMARY KEY, owner TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL, offset INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS audit(
      handle TEXT NOT NULL, owner TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS audit_lookup ON audit(handle,created);
    CREATE TABLE IF NOT EXISTS orders(
      launch TEXT PRIMARY KEY, owner TEXT NOT NULL, slug TEXT NOT NULL, source TEXT NOT NULL,
      state TEXT NOT NULL, credit INTEGER NOT NULL, replaces TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS open_checkout ON orders(owner) WHERE state IN ('creating','pending','processing');
    CREATE TABLE IF NOT EXISTS converted(
      original TEXT NOT NULL, upgrade TEXT NOT NULL, PRIMARY KEY(original,upgrade));
    CREATE TABLE IF NOT EXISTS mock_ai(owner TEXT NOT NULL, feature TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS mock_ai_action(id TEXT PRIMARY KEY,owner TEXT NOT NULL,op TEXT NOT NULL,at INTEGER NOT NULL,charge INTEGER NOT NULL,state TEXT NOT NULL,created INTEGER NOT NULL,UNIQUE(owner,op));
    CREATE INDEX IF NOT EXISTS mock_usage ON mock_ai(owner,at);
    CREATE INDEX IF NOT EXISTS by_owner ON testers(owner);
    CREATE INDEX IF NOT EXISTS by_launch ON receipt_launches(launch);
    CREATE TABLE IF NOT EXISTS mock_results(owner TEXT NOT NULL, topic TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(owner,topic));
    CREATE TABLE IF NOT EXISTS refund_refs(event TEXT PRIMARY KEY,reference TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS receipt_info(payment TEXT PRIMARY KEY, actual INTEGER NOT NULL,total INTEGER NOT NULL,tax INTEGER,localAmount TEXT,localCurrency TEXT,inclusive INTEGER);
    CREATE INDEX IF NOT EXISTS delivery_payment_kind ON deliveries(payment,kind,state);
    CREATE TABLE IF NOT EXISTS grants(
      launch TEXT PRIMARY KEY, payment TEXT UNIQUE NOT NULL, purchased INTEGER NOT NULL,
      total INTEGER NOT NULL, tax INTEGER, confirmation TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS credit_spend(
      original TEXT PRIMARY KEY, upgrade TEXT NOT NULL, cents INTEGER NOT NULL, recorded INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS duplicate_log(
      event TEXT NOT NULL, payment TEXT NOT NULL, received INTEGER NOT NULL, source TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS duplicate_lookup ON duplicate_log(payment);
    CREATE TABLE IF NOT EXISTS resolutions(payment TEXT PRIMARY KEY, result TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS bookings(launch TEXT PRIMARY KEY, quote TEXT NOT NULL, offset INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sandbox_schema(version INTEGER PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS event_orders(event TEXT PRIMARY KEY, launch TEXT NOT NULL);
   `);
    // Preserve historical collisions for audit. The first spend owns the original forever.
    if (!this.db.prepare("SELECT 1 FROM sandbox_schema WHERE version=2").get())
      this.atomic(() => {
        this.db.exec(`
        INSERT OR IGNORE INTO grants
          SELECT l.launch,r.payment,coalesce((SELECT min(d.received) FROM deliveries d WHERE d.payment=r.payment AND d.kind IN ('mock.paid','payment.succeeded')),r.updated),
          round(r.price*100),NULL,'confirmation.'||l.launch
          FROM receipt_launches l JOIN receipts r USING(payment) JOIN testers t ON t.launch=l.launch WHERE r.started IS NOT NULL ORDER BY r.rowid;
        INSERT OR IGNORE INTO credit_spend
          SELECT c.original,c.upgrade,-1,o.created FROM converted c JOIN orders o ON o.launch=c.upgrade ORDER BY o.created,c.rowid;
        INSERT OR IGNORE INTO sandbox_schema VALUES(2);`);
      });
  }
  atomic<T>(fn: () => T): T {
    this.db.exec("SAVEPOINT sandbox_action");
    try {
      const value = fn();
      this.db.exec("RELEASE sandbox_action");
      return value;
    } catch (e) {
      this.db.exec("ROLLBACK TO sandbox_action; RELEASE sandbox_action");
      throw e;
    }
  }
  preview<T>(fn: () => T) {
    this.db.exec("SAVEPOINT preview_only");
    try {
      return fn();
    } finally {
      this.db.exec("ROLLBACK TO preview_only; RELEASE preview_only");
    }
  }
  version(owner: string) {
    const now = this.clock(owner),
      s = this.summary(owner, now);
    const change = this.db
      .prepare(
        `SELECT max(d.rowid) event FROM deliveries d JOIN event_orders e ON e.event=d.id JOIN testers t ON t.launch=e.launch WHERE t.owner=? AND d.state='processed'`,
      )
      .get(owner) as { event: number | null };
    return [
      this.clock(owner, 0),
      change.event,
      s.current?.launch,
      s.end,
      s.remainingDays,
      this.timeline(owner)[0]?.status,
    ].join(".");
  }
  mock<T>(owner: string, topic: string, fallback: T): T {
    const row = this.db
      .prepare("SELECT result FROM mock_results WHERE owner=? AND topic=?")
      .get(owner, topic) as { result: string } | undefined;
    return row ? (JSON.parse(row.result) as T) : fallback;
  }
  saveMock(owner: string, topic: string, result: unknown) {
    this.db
      .prepare("INSERT OR REPLACE INTO mock_results VALUES(?,?,?)")
      .run(owner, topic, JSON.stringify(result));
  }
  profiles() {
    return this.db
      .prepare("SELECT handle,owner FROM profiles WHERE enabled=1")
      .all() as { handle: string; owner: string }[];
  }
  profile(handle: string) {
    return this.db
      .prepare("SELECT owner,enabled FROM profiles WHERE handle=?")
      .get(handle) as { owner: string; enabled: number } | undefined;
  }
  record(owner: string, actor: string, action: string) {
    this.db
      .prepare(
        "INSERT INTO audit SELECT handle,owner,?,?,? FROM profiles WHERE owner=?",
      )
      .run(actor, action, Date.now(), owner);
  }
  enable(handle: string, enabled: boolean, actor: string) {
    return this.atomic(() => {
      this.db
        .prepare(
          "INSERT INTO profiles(handle,owner,enabled) VALUES(?,?,?) ON CONFLICT(handle) DO UPDATE SET enabled=excluded.enabled",
        )
        .run(handle, handle, +enabled);
      const owner = this.profile(handle)!.owner;
      this.record(owner, actor, enabled ? "enable" : "disable");
      return owner;
    });
  }
  reset(owner: string, actor: string) {
    return this.atomic(() => {
      this.record(owner, actor, "reset");
      this.db
        .prepare(
          "UPDATE orders SET state='cancelled' WHERE owner=? AND state IN ('creating','pending','processing')",
        )
        .run(owner);
      this.db
        .prepare(
          "UPDATE profiles SET owner=?,offset=0 WHERE owner=? AND enabled=1",
        )
        .run(randomUUID(), owner);
    });
  }
  clock(owner: string, real = Date.now()) {
    const p = this.db
      .prepare("SELECT offset FROM profiles WHERE owner=?")
      .get(owner) as { offset: number } | undefined;
    return real + (p?.offset ?? 0);
  }
  advance(owner: string, actor: string, days: 1 | 7 | 30 | "expire" | "reset") {
    return this.atomic(() => {
      const real = Date.now(),
        now = this.clock(owner, real);
      if (
        this.db
          .prepare(
            "SELECT 1 FROM orders WHERE owner=? AND state IN ('creating','pending','processing') AND created>?",
          )
          .get(owner, real - 1800000)
      )
        throw new SandboxError(
          "Complete or cancel the open checkout before changing the clock",
        );
      const target =
        days === "expire"
          ? Math.max(
              now,
              ...this.personalTerms(owner, now).map((t) => t.expires),
            )
          : days === "reset"
            ? real
            : now + days * day;
      this.db
        .prepare("UPDATE profiles SET offset=? WHERE owner=? AND enabled=1")
        .run(target - real, owner);
      this.record(owner, actor, "clock " + days);
    });
  }
  summary(owner: string, now = this.clock(owner)) {
    const terms = this.personalTerms(owner, now);
    const current = terms.filter((t) => t.started <= now).at(-1) ?? null;
    const scheduled = terms.filter((t) => t.started > now);
    let end = current?.expires ?? null;
    for (const t of scheduled) {
      if (end === null || t.started > end) break;
      end = Math.max(end, t.expires);
    }
    return {
      now,
      current,
      periodStart: current?.started ?? null,
      periodEnd: current?.expires ?? null,
      end,
      remainingDays: end ? Math.ceil((end - now) / day) : 0,
      scheduled,
      next: scheduled[0] ?? null,
      renewals: scheduled.filter((t) => t.tier === current?.tier),
    };
  }
  current(owner: string, now = this.clock(owner)) {
    return this.summary(owner, now).current ?? undefined;
  }
  spent(launch: string) {
    return !!this.db
      .prepare("SELECT 1 FROM credit_spend WHERE original=?")
      .get(launch);
  }
  grant(launch: string) {
    return this.db
      .prepare("SELECT * FROM grants WHERE launch=?")
      .get(launch) as
      | {
          purchased: number;
          total: number;
          tax: number | null;
          confirmation: string;
          payment: string;
        }
      | undefined;
  }
  auditCounts(launch: string) {
    const count = (sql: string) =>
      (this.db.prepare(sql).get(launch) as { n: number }).n;
    return {
      payments: count("SELECT count(*) n FROM receipt_launches WHERE launch=?"),
      grants: count("SELECT count(*) n FROM grants WHERE launch=?"),
      confirmations: count(
        "SELECT count(DISTINCT confirmation) n FROM grants WHERE launch=?",
      ),
      sources: count("SELECT count(*) n FROM credit_spend WHERE upgrade=?"),
      spent: count(
        "SELECT coalesce(sum(max(0,cents)),0) n FROM credit_spend WHERE upgrade=?",
      ),
      duplicates: count(
        "SELECT count(*) n FROM duplicate_log JOIN receipt_launches USING(payment) WHERE launch=?",
      ),
    };
  }
  resolution(payment: string) {
    return (
      this.db
        .prepare("SELECT result FROM resolutions WHERE payment=?")
        .get(payment) as { result: string } | undefined
    )?.result;
  }
  duplicateRefund(owner: string, payment: string) {
    const d = this.db
      .prepare(
        `SELECT d.id,d.kind,d.payment FROM deliveries d JOIN receipt_launches l ON d.payment=l.payment
      JOIN testers t ON t.launch=l.launch WHERE t.owner=? AND d.payment=? AND d.kind IN ('mock.refunded','mock.partial','refund.created','refund.updated') AND d.state='processed' ORDER BY d.rowid DESC LIMIT 1`,
      )
      .get(owner, payment) as Delivery | undefined;
    if (!d) throw new SandboxError(missingRefund);
    if (this.claim(d, "Refund replay"))
      throw new SandboxError("Refund replay could not be verified.");
  }
  replay(owner: string, payment: string, times = 10) {
    return this.atomic(() => {
      const event = this.db
        .prepare(
          `SELECT d.id,d.payment,d.kind FROM deliveries d JOIN receipt_launches l ON l.payment=d.payment
        JOIN testers t ON t.launch=l.launch JOIN grants g ON g.payment=d.payment
        WHERE t.owner=? AND d.payment=? AND d.state='processed' AND d.kind IN ('payment.succeeded','mock.paid')
        ORDER BY d.rowid LIMIT 1`,
        )
        .get(owner, payment) as Delivery | undefined;
      if (!event) throw new SandboxError("No confirmed event for this payment");
      for (let i = 0; i < times; i++)
        if (this.claim(event, "Replay")) throw Error("Replay was accepted");
      return event.id;
    });
  }
  usage(owner: string, from: number, to: number, feature?: string) {
    return this.db
      .prepare(
        "SELECT count(*) AS used,min(at) AS first FROM mock_ai WHERE owner=? AND at>=? AND at<=?" +
          (feature ? " AND feature=?" : ""),
      )
      .get(owner, from, to, ...(feature ? [feature] : [])) as {
      used: number;
      first: number | null;
    };
  }
  reserveMock(owner:string,feature:string,now:number,op:string,temporary=false){
    if(temporary)this.db.prepare("UPDATE mock_ai_action SET op=id WHERE owner=? AND op=? AND state=\x27SUCCESS\x27 AND created<?").run(owner,op,Date.now()-600000)
    const id=randomUUID()
    this.db.prepare("INSERT INTO mock_ai VALUES(?,?,?)").run(owner,feature,now)
    this.db.prepare("INSERT INTO mock_ai_action VALUES(?,?,?,?,last_insert_rowid(),'PENDING',?)").run(id,owner,op,now,Date.now())
    return id
  }
  finishMock(id:string,ok:boolean){
    this.atomic(()=>{
    if(ok)this.db.prepare("UPDATE mock_ai_action SET state='SUCCESS' WHERE id=? AND state='PENDING'").run(id)
    else {
      this.db.prepare("DELETE FROM mock_ai WHERE rowid IN (SELECT charge FROM mock_ai_action WHERE id=? AND state='PENDING')").run(id)
      this.db.prepare("DELETE FROM mock_ai_action WHERE id=? AND state='PENDING'").run(id)
    }
    })
  }
  mockHistory(owner:string){
    return this.db.prepare("SELECT m.feature, m.at,coalesce(a.state,'SUCCESS') status FROM mock_ai m LEFT JOIN mock_ai_action a ON a.charge=m.rowid AND a.owner=m.owner WHERE m.owner=? ORDER BY m.at DESC LIMIT 50").all(owner) as {feature:string,at:number,status:string}[]
  }
  recoverMock(owner:string){
    const rows=this.db.prepare("SELECT id FROM mock_ai_action WHERE owner=? AND state='PENDING' AND created<?").all(owner,Date.now()-600000) as {id:string}[]
    for(const row of rows)this.finishMock(row.id,false)
  }
  consume(owner: string, feature: string, now: number) {
    this.db
      .prepare("INSERT INTO mock_ai VALUES(?,?,?)")
      .run(owner, feature, now);
  }
  upgrade(owner: string, tier: string, now = this.clock(owner)) {
    const terms = this.personalTerms(owner, now);
    const coach =
      tier === "FULL_PATH" && this.current(owner, now)?.tier === "COACH"
        ? terms.filter((t) => t.tier === "COACH")
        : [];
    return prorate(
      coach.filter((t) => !this.spent(t.launch)),
      now,
    );
  }
  // Reserve before network I/O. The partial unique index arbitrates across processes.
  reserve(owner: string, q: Quote, source = "Whop Sandbox") {
    return this.atomic(() => {
      const launch = randomUUID(),
        real = Date.now();
      if (
        !this.db
          .prepare("SELECT 1 FROM profiles WHERE owner=? AND enabled=1")
          .get(owner)
      )
        throw Error("inactive");
      this.db
        .prepare(
          "UPDATE orders SET state='expired' WHERE owner=? AND ((state='creating' AND created<?) OR (state IN ('pending','processing') AND created<?))",
        )
        .run(owner, real - 60000, real - 30 * 60000);
      const open = this.db
        .prepare(
          "SELECT o.*,l.session FROM orders o LEFT JOIN launches l ON l.id=o.launch WHERE o.owner=? AND state IN ('creating','pending','processing')",
        )
        .get(owner) as
        | {
            launch: string;
            slug: string;
            session: string;
            source: string;
            state: string;
            credit: number;
          }
        | undefined;
      if (open) {
        if (
          open.slug === q.slug &&
          open.session &&
          open.source === source &&
          open.state === "pending"
        )
          return {
            id: open.launch,
            session: open.session,
            credit: open.credit,
          };
        throw Error("checkout_busy");
      }
      const { credit, replaces, items } = this.upgrade(
        owner,
        q.tier,
        this.clock(owner, real),
      );
      if (credit >= q.price * 100 && source === "Whop Sandbox")
        throw Error("credit_exceeds_price");
      this.db
        .prepare("INSERT INTO orders VALUES(?,?,?,?,'creating',?,?,?)")
        .run(
          launch,
          owner,
          q.slug,
          source,
          credit,
          JSON.stringify(replaces),
          real,
        );
      this.db
        .prepare("INSERT INTO bookings VALUES(?,?,?)")
        .run(launch, JSON.stringify(items), this.clock(owner, 0));
      return { id: launch, session: null, credit };
    });
  }
  state(
    owner: string,
    id: string,
    state: "failed" | "cancelled" | "processing" | "expired",
  ) {
    return (
      this.db
        .prepare(
          "UPDATE orders SET state=? WHERE owner=? AND launch=? AND state IN ('creating','pending','processing')",
        )
        .run(state, owner, id).changes === 1
    );
  }
  complete(
    owner: string,
    q: Quote,
    c: { id: string; session: string; variant: string },
    credit: number,
  ) {
    this.atomic(() => {
      const result = this.db
        .prepare(
          "UPDATE orders SET state='pending' WHERE owner=? AND launch=? AND state='creating' AND credit=? AND EXISTS (SELECT 1 FROM profiles WHERE owner=? AND enabled=1)",
        )
        .run(owner, c.id, credit, owner);
      if (!result.changes) throw Error("inactive");
      this.launch(
        {
          ...q,
          variant: c.variant,
          price: Math.max(0, Math.round(q.price * 100) - credit) / 100,
        },
        c,
        owner,
      );
    });
  }
  order(id: string) {
    return this.db.prepare("SELECT * FROM orders WHERE launch=?").get(id) as
      | {
          owner: string;
          slug: string;
          source: string;
          state: string;
          credit: number;
          replaces: string;
          created: number;
        }
      | undefined;
  }
  linkEvent(event: string, launch: string) {
    this.db
      .prepare("INSERT OR IGNORE INTO event_orders VALUES(?,?)")
      .run(event, launch);
  }
  details(
    owner: string,
    launch: string,
    payment: string | null,
    summary = this.summary(owner),
  ): Details {
    const x = this.db
      .prepare(
        `SELECT l.price,coalesce(o.credit,0) credit,r.started,r.expires,r.refund,g.total,g.tax,g.purchased,
      coalesce(i.actual,g.purchased-b.offset) actual,i.localCurrency,i.localAmount,i.inclusive,
      (SELECT min(d.received) FROM deliveries d WHERE d.payment=r.payment AND d.kind='payment.succeeded' AND d.state='processed') received
      FROM testers t JOIN launches l ON l.id=t.launch LEFT JOIN orders o ON o.launch=t.launch
      LEFT JOIN receipt_launches rl ON rl.launch=l.id AND rl.payment=? LEFT JOIN receipts r ON r.payment=rl.payment
      LEFT JOIN grants g ON g.payment=r.payment AND g.launch=l.id LEFT JOIN bookings b ON b.launch=l.id LEFT JOIN receipt_info i ON i.payment=r.payment
      WHERE t.owner=? AND t.launch=?`,
      )
      .get(payment, owner, launch) as {
      price: number;
      credit: number;
      started: number | null;
      expires: number | null;
      refund: number | null;
      total: number | null;
      tax: number | null;
      purchased: number | null;
      actual: number | null;
      localAmount: string | null;
      localCurrency: string | null;
      inclusive: number | null;
      received: number | null;
    };
    const refund = x.refund ?? 0;
    return {
      currency: "USD",
      original: (Math.round(x.price * 100) + x.credit) / 100,
      subtotal: x.price,
      discount: 0,
      credit: x.credit / 100,
      tax: x.tax === null ? null : x.tax / 100,
      inclusive: !!x.inclusive,
      total: x.total === null ? null : x.total / 100,
      refund: refund / 100,
      refundable: x.total === null ? null : Math.max(0, x.total - refund) / 100,
      local:
        x.localAmount && x.localCurrency
          ? { amount: x.localAmount, currency: x.localCurrency }
          : null,
      actual: x.actual,
      simulated: x.purchased,
      received: x.received,
      start: x.started,
      expires: x.expires,
      periodEnd: summary.periodEnd,
      end: summary.end,
    };
  }
  timeline(owner: string) {
    const rows = this.db
      .prepare(
        `
      SELECT l.id launch,l.tier,l.days,l.price,l.created,coalesce(o.source,'Whop Sandbox') source,coalesce(o.credit,0) credit,
        coalesce(r.status,CASE WHEN o.state IN ('pending','processing') AND l.created<? THEN 'expired' ELSE o.state END,
          CASE WHEN l.created<? THEN 'expired' ELSE 'pending' END) status,
        EXISTS(SELECT 1 FROM deliveries d WHERE d.payment=r.payment AND d.state='processed' AND d.kind IN ('mock.refunded','mock.partial','refund.created','refund.updated')) hasRefund,
        EXISTS(SELECT 1 FROM deliveries d WHERE d.payment=r.payment AND d.state='processed' AND d.kind IN ('mock.paid','payment.succeeded')) hasSuccess,
        r.payment,r.started,r.expires,coalesce(r.refund,0) refund,coalesce(r.updated,l.created) updated
      FROM testers t JOIN launches l ON l.id=t.launch LEFT JOIN orders o ON o.launch=l.id
      LEFT JOIN receipt_launches rl ON rl.launch=l.id LEFT JOIN receipts r ON r.payment=rl.payment
      WHERE t.owner=? ORDER BY l.rowid DESC,r.updated DESC LIMIT 100`,
      )
      .all(Date.now() - 1800000, Date.now() - 1800000, owner) as Array<{
      hasRefund: number;
      hasSuccess: number;
      launch: string;
      tier: string;
      days: number;
      price: number;
      created: number;
      source: string;
      credit: number;
      status: string;
      payment: string | null;
      started: number | null;
      expires: number | null;
      refund: number;
      updated: number;
    }>;
    const summary = this.summary(owner);
    return rows.map((r) => ({
      ...r,
      details: this.details(owner, r.launch, r.payment, summary),
    }));
  }
  archived(handle: string, owner: string) {
    return this.db
      .prepare(
        `SELECT l.created,l.tier,l.days,l.price,coalesce(o.source,'Whop Sandbox') source,
      coalesce(r.status,o.state,'expired') status,r.payment FROM testers t JOIN launches l ON l.id=t.launch
      LEFT JOIN orders o ON o.launch=t.launch LEFT JOIN receipt_launches rl ON rl.launch=l.id
      LEFT JOIN receipts r ON r.payment=rl.payment WHERE t.owner<>?
      AND t.owner IN (SELECT owner FROM audit WHERE handle=?) ORDER BY l.created DESC LIMIT 100`,
      )
      .all(owner, handle);
  }
  center(handle: string, owner: string) {
    const now = this.clock(owner);
    return {
      now,
      summary: this.summary(owner, now),
      duplicates: this.db
        .prepare(
          `SELECT d.event,d.payment,d.source,count(*) attempts,max(d.received) received
        FROM duplicate_log d JOIN receipt_launches l USING(payment) JOIN testers t ON t.launch=l.launch
        WHERE t.owner=? GROUP BY d.event,d.payment,d.source ORDER BY received DESC LIMIT 80`,
        )
        .all(owner) as {
        event: string;
        payment: string;
        source: string;
        attempts: number;
        received: number;
      }[],
      archive: this.archived(handle, owner),
      term: this.current(owner, now),
      terms: this.personalTerms(owner, now),
      payments: this.timeline(owner).map((p) => {
        const grant = this.grant(p.launch),
          paid = grant?.total ?? 0;
        return {
          ...p,
          original: Math.round(p.price * 100) + p.credit,
          paid,
          refundable: Math.max(0, paid - p.refund),
          purchase: grant?.purchased ?? null,
          resolution: p.payment ? (this.resolution(p.payment) ?? null) : null,
          refundEvent:
            p.payment && p.refund
              ? (this.db
                  .prepare(
                    `SELECT d.id,f.reference FROM deliveries d LEFT JOIN refund_refs f ON f.event=d.id WHERE d.payment=? AND d.kind IN ('mock.refunded','mock.partial','refund.created','refund.updated') AND d.state='processed' ORDER BY d.rowid DESC LIMIT 1`,
                  )
                  .get(p.payment) as
                  { id: string; reference: string | null } | undefined)
              : null,
          converted: this.spent(p.launch),
          spends: this.db
            .prepare("SELECT original,cents FROM credit_spend WHERE upgrade=?")
            .all(p.launch),
        };
      }),
      usage: this.db
        .prepare(
          "SELECT feature,count(*) requests,max(at) updated FROM mock_ai WHERE owner=? GROUP BY feature",
        )
        .all(owner),
      events: this.db
        .prepare(
          `SELECT d.*,coalesce(o.source,'Whop Sandbox') source FROM deliveries d
        LEFT JOIN event_orders e ON e.event=d.id LEFT JOIN receipt_launches r ON r.payment=d.payment
        JOIN testers t ON t.launch=coalesce(e.launch,r.launch) LEFT JOIN orders o ON o.launch=t.launch
        WHERE t.owner=? ORDER BY d.rowid DESC LIMIT 80`,
        )
        .all(owner),
      audit: this.db
        .prepare(
          "SELECT action,created,actor,owner FROM audit WHERE handle=? ORDER BY rowid DESC LIMIT 100",
        )
        .all(handle),
    };
  }
  close() {
    this.db.close();
  }
  report(name: string, detail: string) {
    this.db
      .prepare("INSERT OR REPLACE INTO diagnostics VALUES(?,?,?)")
      .run(name, detail, Date.now());
  }
  launch(q: Quote, c: { id: string; session: string }, owner?: string) {
    this.db
      .prepare("INSERT INTO launches VALUES(?,?,?,?,?,?,?)")
      .run(c.id, c.session, q.variant, q.tier, q.days, q.price, Date.now());
    if (owner)
      this.db.prepare("INSERT INTO testers VALUES(?,?)").run(c.id, owner);
  }
  // Match the exact verified receipt to a launch issued to this tester.
  personalReceipt(
    owner: string,
    match?: { payment?: string; launch?: string },
  ) {
    return this.db
      .prepare(
        "SELECT r.payment,l.launch,r.tier,r.days,r.price,r.status,r.refund,r.started,r.expires,r.updated " +
          "FROM testers t JOIN receipt_launches l ON l.launch=t.launch " +
          "JOIN receipts r ON r.payment=l.payment WHERE t.owner=? " +
          (match?.payment
            ? "AND r.payment=? "
            : match?.launch
              ? "AND l.launch=? "
              : "AND r.status IN ('paid','partial') ") +
          "ORDER BY r.updated DESC LIMIT 1",
      )
      .get(
        owner,
        ...(match?.payment
          ? [match.payment]
          : match?.launch
            ? [match.launch]
            : []),
      ) as
      | {
          payment: string;
          launch: string;
          tier: string;
          days: number;
          price: number;
          status: Receipt["status"];
          refund: number;
          started: number | null;
          expires: number | null;
          updated: number;
        }
      | undefined;
  }
  selectedLaunch(owner: string, id: string) {
    return this.db
      .prepare(
        "SELECT l.* FROM launches l JOIN testers t ON l.id=t.launch WHERE l.id=? AND t.owner=?",
      )
      .get(id, owner) as Launch | undefined;
  }
  ownsLaunch(owner: string, launch: string) {
    return !!this.db
      .prepare("SELECT 1 FROM testers WHERE owner=? AND launch=?")
      .get(owner, launch);
  }
  // The active term need not be the most recently purchased one.
  personalTerms(owner: string, now: number) {
    return this.db
      .prepare(
        `
      SELECT l.launch,r.tier,r.days,r.started,r.expires,r.price,r.refund FROM testers t
      JOIN receipt_launches l ON l.launch=t.launch JOIN receipts r ON r.payment=l.payment
      WHERE t.owner=? AND r.status IN ('paid','partial') AND r.started IS NOT NULL
      AND r.expires>? AND r.expires>r.started AND r.tier IN ('COACH','FULL_PATH')
      AND NOT EXISTS (SELECT 1 FROM credit_spend c WHERE c.original=l.launch)
      ORDER BY r.started, r.updated`,
      )
      .all(owner, now) as {
      launch: string;
      tier: "COACH" | "FULL_PATH";
      days: number;
      started: number;
      expires: number;
      price: number;
      refund: number;
    }[];
  }
  personalReceipts(owner: string) {
    return this.db
      .prepare(
        `SELECT l.launch,r.tier,r.days,r.price,r.status,r.refund,r.started,r.expires,r.updated
      FROM testers t JOIN receipt_launches l ON l.launch=t.launch
      JOIN receipts r ON r.payment=l.payment WHERE t.owner=? ORDER BY r.updated DESC LIMIT 20`,
      )
      .all(owner);
  }
  quote(variant: string, reference: unknown, session: string | null) {
    // Whop can redact metadata. Require the exact locally issued session
    // even then, and reject contradictory metadata whenever it is present.
    if (!session) return;
    const q = this.db
      .prepare("SELECT * FROM launches WHERE session=? AND variant=?")
      .get(session, variant) as Launch | undefined;
    if (reference != null && reference !== q?.id) return;
    return q;
  }
  claim(d: Delivery, source = "Webhook") {
    const claimed =
      this.db
        .prepare(
          `INSERT INTO deliveries VALUES(?,?,?,?,'checking',NULL)
     ON CONFLICT(id) DO UPDATE SET state='checking',received=excluded.received,error=NULL
     WHERE (deliveries.state='retry' OR (deliveries.state='checking' AND deliveries.received<excluded.received-30000))
     AND deliveries.payment=excluded.payment AND deliveries.kind=excluded.kind`,
        )
        .run(d.id, d.kind, d.payment, Date.now()).changes === 1;
    if (!claimed)
      this.db
        .prepare(
          `INSERT INTO duplicate_log SELECT id,payment,?,? FROM deliveries WHERE id=? AND payment=? AND kind=?`,
        )
        .run(Date.now(), source, d.id, d.payment, d.kind);
    return claimed;
  }
  processed(id: string) {
    return !!this.db
      .prepare(
        "SELECT 1 FROM deliveries WHERE id=? AND state IN ('processed','ignored')",
      )
      .get(id);
  }
  finish(
    id: string,
    state: "ignored" | "processed" | "retry",
    detail: string | null,
  ) {
    this.db
      .prepare(
        "UPDATE deliveries SET state=?,error=? WHERE id=? AND state='checking'",
      )
      .run(state, detail, id);
  }
  apply(id: string, q: Launch, r: Receipt) {
    this.db.exec("SAVEPOINT settle");
    try {
      const claimed = this.db
        .prepare(
          "UPDATE deliveries SET state=state WHERE id=? AND state='checking' AND payment=?",
        )
        .run(id, r.payment).changes;
      if (claimed) {
        const old = this.db
          .prepare("SELECT * FROM receipts WHERE payment=?")
          .get(r.payment) as
          | {
              status: string;
              started: number | null;
              expires: number | null;
              refund: number;
            }
          | undefined;
        const order = this.order(q.id);
        const tester = this.db
          .prepare("SELECT owner FROM testers WHERE launch=?")
          .get(q.id) as { owner: string } | undefined;
        const now = tester ? this.clock(tester.owner) : Date.now();
        const booking = this.db
          .prepare("SELECT * FROM bookings WHERE launch=?")
          .get(q.id) as { offset: number; quote: string } | undefined;
        const paidAt =
          r.paidAt &&
          (tester
            ? r.paidAt + (booking?.offset ?? this.clock(tester.owner, 0))
            : r.paidAt);
        const resolution = this.resolution(r.payment);
        if (resolution && r.status !== "refunded") {
          if (resolution === "lost") r.status = "disputed";
          else if (r.status === "disputed")
            r.status = r.refund ? "partial" : "paid";
        }
        const failure = [
          "failed",
          "declined",
          "cancelled",
          "insufficient",
        ].includes(r.status);
        const duplicate =
          tester &&
          this.db
            .prepare(
              `SELECT 1 FROM receipt_launches l JOIN receipts a ON a.payment=l.payment WHERE l.launch=? AND l.payment<>? AND a.started IS NOT NULL`,
            )
            .get(q.id, r.payment);
        const changed = this.db
          .prepare(
            "SELECT 1 FROM receipt_launches WHERE payment=? AND launch<>?",
          )
          .get(r.payment, q.id);
        const legacyExpired =
          !order &&
          tester &&
          !old?.started &&
          r.paidAt &&
          Date.now() > q.created + 1800000 &&
          r.paidAt > q.created + 1800000;
        const stale =
          legacyExpired ||
          (order &&
            !old?.started &&
            (["cancelled", "expired"].includes(order.state) ||
              (r.paidAt &&
                (r.paidAt > order.created + 1800000 ||
                  r.paidAt < order.created - 60000))));
        if (duplicate || changed || stale) {
          this.finish(
            id,
            "ignored",
            "Duplicate, closed or mismatched checkout",
          );
          this.db.exec("RELEASE settle");
          return;
        }
        if (
          !old ||
          (old.status !== "refunded" &&
            r.refund >= old.refund &&
            (!old.started || !failure) &&
            (old.status !== "disputed" ||
              r.status === "refunded" ||
              r.status === "disputed" ||
              this.db
                .prepare(
                  "SELECT 1 FROM deliveries WHERE id=? AND kind='dispute.updated'",
                )
                .get(id)))
        ) {
          let start = old?.started ?? null,
            end = old?.expires ?? null;
          if (
            !start &&
            paidAt &&
            (r.status === "paid" || r.status === "partial")
          ) {
            const replaces: string[] = JSON.parse(order?.replaces ?? "[]");
            const items = JSON.parse(booking?.quote ?? "[]") as {
              launch: string;
              cents: number;
              refund: number;
            }[];
            if (tester && replaces.length) {
              const terms = this.personalTerms(tester.owner, paidAt);
              if (
                replaces.some(
                  (ref) =>
                    this.spent(ref) ||
                    !terms.some(
                      (t) =>
                        t.launch === ref &&
                        t.tier === "COACH" &&
                        (booking
                          ? items.some(
                              (i) => i.launch === ref && i.refund === t.refund,
                            )
                          : !t.refund),
                    ),
                )
              ) {
                this.finish(id, "ignored", "Upgrade credit is no longer valid");
                this.db.exec("RELEASE settle");
                return;
              }
              for (const ref of replaces) {
                this.db
                  .prepare("INSERT INTO credit_spend VALUES(?,?,?,?)")
                  .run(
                    ref,
                    q.id,
                    items.find((i) => i.launch === ref)?.cents ?? -1,
                    Date.now(),
                  );
                this.db
                  .prepare("INSERT INTO converted VALUES(?,?)")
                  .run(ref, q.id);
              }
            }
            const last = tester
              ? {
                  end: Math.max(
                    0,
                    ...this.personalTerms(tester.owner, paidAt)
                      .filter((t) => !replaces.includes(t.launch))
                      .map((t) => t.expires),
                  ),
                }
              : (this.db
                  .prepare(
                    "SELECT max(expires) AS end FROM receipts WHERE buyer=? AND tier=? AND status IN ('paid','partial') AND payment NOT IN (SELECT payment FROM receipt_launches JOIN testers USING(launch))",
                  )
                  .get(r.buyer, q.tier) as { end: number | null });
            const period = nextPeriod(paidAt, last.end, q.days);
            start = period.start;
            end = period.end;
            if (r.paidAt)
              this.db
                .prepare(
                  "INSERT OR IGNORE INTO receipt_info VALUES(?,?,?,?,?,?,?)",
                )
                .run(
                  r.payment,
                  r.paidAt,
                  r.total ?? Math.round(q.price * 100),
                  r.tax ?? null,
                  r.metadata?.local?.amount ?? null,
                  r.metadata?.local?.currency ?? null,
                  Number(r.metadata?.inclusive ?? false),
                );
            // One in-app payment confirmation per settled order. No outbound email in Sandbox.
            if (tester)
              this.db
                .prepare("INSERT INTO grants VALUES(?,?,?,?,?,?)")
                .run(
                  q.id,
                  r.payment,
                  paidAt,
                  r.total ?? Math.round(q.price * 100),
                  r.tax ?? null,
                  "confirmation." + q.id,
                );
          }
          if (r.status === "refunded" && start && end && end > now) {
            if (tester) {
              let before = end,
                cursor = refundCursor(now, start);
              for (const term of this.personalTerms(tester.owner, now)) {
                if (term.started < before) continue;
                if (term.started !== before) break;
                const next = cursor + term.expires - term.started;
                this.db
                  .prepare(
                    `UPDATE receipts SET started=?, expires=? WHERE payment IN
                  (SELECT payment FROM receipt_launches WHERE launch=?) AND status IN ('paid','partial') AND started=?`,
                  )
                  .run(cursor, next, term.launch, before);
                before = term.expires;
                cursor = next;
              }
            }
          }
          if (
            r.resolution &&
            ["won", "lost", "prevented"].includes(r.resolution)
          )
            this.db
              .prepare("INSERT OR IGNORE INTO resolutions VALUES(?,?)")
              .run(r.payment, r.resolution);
          if (order)
            this.db
              .prepare("UPDATE orders SET state=? WHERE launch=?")
              .run(r.status, q.id);
          this.db
            .prepare(
              `INSERT INTO receipts VALUES(?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(payment) DO UPDATE SET status=excluded.status,refund=excluded.refund,
           buyer=excluded.buyer,started=excluded.started,expires=excluded.expires,updated=excluded.updated`,
            )
            .run(
              r.payment,
              q.variant,
              q.tier,
              q.days,
              q.price,
              r.buyer,
              r.status,
              r.refund,
              start,
              end,
              Date.now(),
            );
        }
        this.db
          .prepare("INSERT OR IGNORE INTO receipt_launches VALUES(?,?)")
          .run(r.payment, q.id);
        if (r.refund > 0 && r.refundReference)
          this.db
            .prepare("INSERT OR IGNORE INTO refund_refs VALUES(?,?)")
            .run(id, r.refundReference);
        this.finish(id, "processed", null);
      }
      this.db.exec("RELEASE settle");
    } catch (e) {
      this.db.exec("ROLLBACK TO settle; RELEASE settle");
      throw e;
    }
  }
  history() {
    return {
      diagnostics: this.db
        .prepare("SELECT * FROM diagnostics ORDER BY updated DESC")
        .all(),
      launches: this.db
        .prepare(
          "SELECT tier,days,price,created FROM launches WHERE session NOT LIKE 'sim_%' ORDER BY created DESC LIMIT 10",
        )
        .all(),
      receipts: this.db
        .prepare(
          "SELECT r.payment,tier,days,price,status,refund,started,expires,updated,coalesce(i.total,g.total) total,coalesce(i.tax,g.tax) tax FROM receipts r LEFT JOIN receipt_info i USING(payment) LEFT JOIN grants g USING(payment) WHERE r.payment NOT LIKE 'sim_%' ORDER BY updated DESC LIMIT 100",
        )
        .all(),
      events: this.db
        .prepare(
          "SELECT kind,payment,received,state,error FROM deliveries WHERE kind NOT LIKE 'mock.%' ORDER BY received DESC LIMIT 100",
        )
        .all(),
    };
  }
}
let store: SandboxStore | undefined;
const dir = join(process.cwd(), ".runtime", "whop-sandbox-data");
// Keep the payment fence in force even during a Sandbox API outage.
export function registry() {
  if (store) return store;
  const files = existsSync(dir)
    ? readdirSync(dir).filter((x) => /^biz_[a-zA-Z0-9]+\.sqlite$/.test(x))
    : [];
  if (files.length > 1) throw Error("Ambiguous sandbox database");
  if (
    files.length &&
    process.env.WHOP_SANDBOX_COMPANY_ID &&
    files[0] !== process.env.WHOP_SANDBOX_COMPANY_ID.trim() + ".sqlite"
  )
    throw Error("Mismatch in Sandbox identity");
  if (files.length) return (store = new SandboxStore(join(dir, files[0])));
  if (
    (existsSync(dir) || process.env.WHOP_SANDBOX_ENABLED === "true") &&
    process.env.NODE_ENV === "production"
  )
    throw Error("Missing sandbox database");
  return null;
}
export function database() {
  const { company } = settings();
  if (!store) {
    if (
      existsSync(dir) &&
      readdirSync(dir).some((x) => x.endsWith(".sqlite")) &&
      registry()
    )
      return store!;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    store = new SandboxStore(join(dir, company + ".sqlite"));
  }
  return store;
}
