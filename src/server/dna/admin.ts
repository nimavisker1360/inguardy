import { z } from "zod";
import prisma from "@/lib/prisma";
import { offers } from "@/server/payments/whop/catalog";
import { coverage, diff, schema, valid } from "./validate";
import { bank, json, present, slots, withGoals, type Bank } from "./model";
import { Issue } from "./service";
import { draw } from "./engine";
import { reportFor } from "./report";
import { stats } from "./stats";
import { scope } from "@/lib/academy/placement";
export async function inspect(id: number, days: number) {
  const versions = await prisma.dnaRevision.findMany({
    where: { bank },
    orderBy: { id: "desc" },
    select: {
      id: true,
      published: true,
      actor: true,
      action: true,
      source: true,
      createdAt: true,
    },
  });
  const selected = id || versions[0]?.id;
  if (!selected || !versions.some((v) => v.id === selected))
    throw new Issue(404, "seed");
  const [row, lessons, metrics] = await Promise.all([
    prisma.dnaRevision.findUniqueOrThrow({ where: { id: selected } }),
    prisma.academyLesson.findMany({
      where: { course: { slug: scope[1] } },
      select: { sourceId: true, published: true },
    }),
    stats(days),
  ]);
  const live = versions.find((v) => v.published);
  const published =
    live &&
    (await prisma.dnaRevision.findUnique({
      where: { id: live.id },
      select: { form: true },
    }));
  let available = false;
  if (published)
    try {
      valid(published.form);
      available = true;
    } catch {
      available = false;
    }
  const form = schema.parse(row.form);
  return { versions, form, metrics, lessons, selected, available };
}
export type AdminData = Awaited<ReturnType<typeof inspect>>;
const serial = z.number().int().nonnegative();
const command = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.enum(["diff", "save", "publish"]),
    base: serial,
    form: schema,
  }),
  z.strictObject({ op: z.literal("rollback"), base: serial, source: serial }),
  z.strictObject({ op: z.literal("sample"), form: schema }),
  z.strictObject({
    op: z.literal("grade"),
    form: schema,
    ids: z.array(z.string()).length(15),
    answers: z.record(z.string(), z.string()),
  }),
]);
export async function manage(actor: string, input: unknown) {
  const parsed = command.safeParse(input);
  if (!parsed.success)
    throw new Issue(
      400,
      "schema " +
        parsed.error.issues
          .slice(0, 3)
          .map((i) => i.path.join("."))
          .join(", "),
    );
  const c = parsed.data;
  if (c.op === "sample" || c.op === "grade") {
    const f = withGoals(check(c.form));
    if (c.op === "sample")
      return {
        questions: draw(f, []).map((x) =>
          present(
            f.items.find((q) => q.id === x.id)!,
            x.order,
          ),
        ),
      };
    const sample = c.ids.map((id) => ({
      id,
      order:
        f.items
          .find((q) => q.id === id && q.active)
          ?.options.map((o) => o.id) ?? [],
    }));
    if (
      new Set(sample.map((x) => f.items.find((q) => q.id === x.id)?.slot))
        .size !== slots.length ||
      !sample.every((q) => q.order.includes(c.answers[q.id]))
    )
      throw new Issue(400, "answers");
    return {
      report: reportFor(f, sample, c.answers),
      preview: {
        plans: await offers(),
        tier: "free",
        next: null,
        basic: false,
      },
    };
  }
  function check(form: Bank) {
    try {
      return valid(form);
    } catch {
      throw new Issue(400, "coverage");
    }
  }
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(172715)`;
    const latest = await tx.dnaRevision.findFirst({
      where: { bank },
      orderBy: { id: "desc" },
    });
    if (!latest || latest.id !== c.base) throw new Issue(409, "stale");
    const old = schema.parse(latest.form);
    let form: Bank,
      source = latest.id;
    if (c.op === "rollback") {
      const version = await tx.dnaRevision.findFirst({
        where: { bank, id: c.source, published: true },
      });
      if (!version) throw new Issue(400, "version");
      form = check(schema.parse(version.form));
      source = version.id;
    } else form = c.form;
    const delta = diff(old, form);
    if (c.op === "diff") return { delta, coverage: coverage(form) };
    if (c.op !== "rollback" && delta.missing.length)
      throw new Issue(400, "archive");
    if (c.op !== "save") check(form);
    const row = await tx.dnaRevision.create({
      data: {
        actor,
        source,
        bank,
        action: c.op,
        form: json(form),
        published: c.op !== "save",
      },
    });
    return { id: row.id };
  });
}
