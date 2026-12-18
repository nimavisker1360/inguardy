import { groups, paid, schedule } from "./repeat";
import { z } from "zod";
import type { DnaAttempt, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import type { FormView, Kind } from "@/lib/dna";
import {
  bank,
  json,
  present,
  withGoals,
  type Answers,
  type Bank,
  type Sample,
} from "./model";
import { valid } from "./validate";
import { reportFor } from "./report";
import { adapt, context, draw } from "./engine";
export class Issue extends Error {
  constructor(
    public status: number,
    code: string,
  ) {
    super(code);
  }
}
const id = z.string().min(1).max(64),
  sequence = z.number().int().nonnegative();
export const action = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("start"),
    kind: z.enum(["initial_assessment", "monthly", "supplement"]),
  }),
  z.strictObject({
    op: z.literal("click"),
    id,
    slug: z.string().regex(/^(COACH|FULL_PATH)_(30|90|180|365)D$/),
  }),
  z.strictObject({ op: z.literal("read"), id }),
  z.strictObject({
    op: z.literal("save"),
    id,
    sequence,
    question: id,
    option: id,
    cursor: z.number().int().nonnegative().max(15),
  }),
  z.strictObject({ op: z.literal("submit"), id, sequence }),
]);
export type Command = z.infer<typeof action>;
export function view(a: DnaAttempt, f: Bank): FormView {
  const sample = a.sample as Sample,
    answers = a.answers as Answers,
    { P1, P3 } = context(f, sample, answers);
  return {
    id: a.id,
    kind: a.kind as Kind,
    sequence: a.sequence,
    cursor: a.cursor,
    answers,
    conflict: P1 === "never" && ["few", "some", "many"].includes(P3),
    questions: sample.map(({ id, order }) =>
      present(
        f.items.find((x) => x.id === id)!,
        order,
      ),
    ),
  };
}
export async function inventory(userId: string) {
  const rows = await prisma.dnaAttempt.findMany({
    where: { userId },
    orderBy: { startedAt: "desc" },
    select: { id: true, kind: true, submittedAt: true },
  });
  const options = schedule(rows, await paid(prisma, userId));
  return { rows, options, ready: options[0].ready && !options[0].open };
}
async function start(
  tx: Prisma.TransactionClient,
  userId: string,
  kind: Kind,
  excluded: boolean,
) {
  const rows = await tx.dnaAttempt.findMany({
    where: { userId },
    orderBy: { startedAt: "desc" },
    select: { sample: true, kind: true, submittedAt: true, id: true },
  });
  const option = schedule(rows, await paid(tx, userId)).find(
    (o) => o.kind === kind,
  );
  if (!option) throw new Issue(403, "access");
  if (option.open) return option.open;
  if (!option.ready) throw new Issue(409, "early");
  const revision = await tx.dnaRevision.findFirst({
    where: { bank, published: true },
    orderBy: { id: "desc" },
  });
  if (!revision) throw new Issue(503, "unavailable");
  let f: Bank;
  try {
    f = withGoals(valid(revision.form));
  } catch {
    console.error("Assessment publication invalid", revision.id);
    throw new Issue(503, "unavailable");
  }
  const sample = draw(
    f,
    rows.map((r) => r.sample as Sample),
    groups(kind, rows.filter((a) => a.kind === kind).length),
  );
  return (
    await tx.dnaAttempt.create({
      data: {
        kind,
        userId,
        excluded,
        revisionId: revision.id,
        algorithm: "dna-1",
        sample: json(sample),
      },
    })
  ).id;
}
export async function execute(
  userId: string,
  input: Command,
  excluded = false,
) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"dna:" + userId}, 1))`;
    const id =
      input.op === "start"
        ? await start(tx, userId, input.kind, excluded)
        : input.id;
    const row = await tx.dnaAttempt.findFirst({
      where: { id, userId },
      include: { revision: true },
    });
    if (!row) throw new Issue(404, "missing");
    if (input.op === "click") {
      if (!row.submittedAt) throw new Issue(400, "incomplete");
      await tx.dnaClick.createMany({
        data: [{ attemptId: id, slug: input.slug }],
        skipDuplicates: true,
      });
      return { id };
    }
    if (row.submittedAt) return { id, report: row.result };
    if (row.kind !== "initial_assessment" && !(await paid(tx, userId)))
      throw new Issue(403, "access");
    const form = withGoals(valid(row.revision.form)),
      sample = row.sample as Sample,
      answers = row.answers as Answers;
    if (input.op === "read" || input.op === "start")
      return { form: view(row, form) };
    if (input.sequence !== row.sequence) throw new Issue(409, "stale");
    if (input.op === "save") {
      const item = sample.find((q) => q.id === input.question);
      if (!item?.order.includes(input.option) || input.cursor > sample.length)
        throw new Issue(400, "option");
      const first = !answers[sample[0].id] && item === sample[0];
      answers[item.id] = input.option;
      const updated = await tx.dnaAttempt.update({
        where: { id },
        data: {
          answers,
          cursor: input.cursor,
          sequence: { increment: 1 },
          ...(first ? { sample: json(adapt(form, sample, answers)) } : {}),
        },
      });
      return { form: view(updated, form) };
    }
    if (!sample.every(({ id, order }) => order.includes(answers[id])))
      throw new Issue(400, "incomplete");
    const report = reportFor(form, sample, answers, row.revisionId);
    const saved = await tx.dnaAttempt.update({
      where: { id },
      data: { submittedAt: new Date(), result: json(report) },
    });
    return { id, report: saved.result };
  });
}
