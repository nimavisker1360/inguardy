import { createHash } from "node:crypto";
import { PrismaClient, type AcademyPlacementRevision, type Prisma } from "@prisma/client";
import { z } from "zod";
import { bankSchema, locales, type Bank, type Destination } from "@/lib/academy/placement";
import { catalogLock, AcademyError } from "./service";
import { checkRoutes, curriculum } from "./placement-targets";
import { FormError, exportForm, parseForm, readPackage, importForm } from "./placement-form";

// Do not send validation errors from writes containing private fields to Prisma's error logger.
const globals = globalThis as typeof globalThis & { placementDb?: PrismaClient };
const privateDb = (globals.placementDb ??= new PrismaClient({ log: [], errorFormat: "minimal" }));
const base = { locale: locales, head: z.number().int().nonnegative() };
const revision = z.number().int().positive();
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("read"), locale: locales, revision: revision.optional() }),
  z.strictObject({ action: z.literal("export"), locale: locales, revision, privateKey: z.boolean() }),
  z.strictObject({
    action: z.enum(["dryRun", "import"]),
    ...base,
    zip: z.string().max(2000000).optional(),
    files: z.unknown().optional(),
  }),
  z.strictObject({ action: z.literal("save"), ...base, form: bankSchema }),
  z.strictObject({ action: z.literal("publish"), ...base }),
  z.strictObject({ action: z.literal("rollback"), ...base, revision }),
]);
export type Snapshot = Bank & { routes?: Destination[] };
export function snapshot(row: AcademyPlacementRevision) {
  return row.form as unknown as Snapshot;
}
function changes(previous: Bank | undefined, f: Bank) {
  const before = previous?.questions ?? [],
    after = f.questions;
  const changed = new Set<string>();
  for (const [i, q] of after.entries()) {
    if (JSON.stringify(q) !== JSON.stringify(before[i])) changed.add(q.id);
  }
  for (const q of before) if (!after.some((x) => q.id === x.id)) changed.add(q.id);
  const config = (form: Bank) => JSON.stringify({ ...form, questions: undefined });
  if (!previous || config(previous) !== config(f)) changed.add("$rules");
  return [...changed];
}
async function view(db: Prisma.TransactionClient, locale: Bank["locale"], requested?: number) {
  const history = await db.academyPlacementRevision.findMany({
    where: { locale },
    orderBy: { revision: "desc" },
    select: {
      revision: true,
      version: true,
      action: true,
      published: true,
      actor: true,
      createdAt: true,
      changedIds: true,
      source: true,
    },
  });
  const head = history[0]?.revision ?? 0,
    live = history.find((h) => h.published)?.revision;
  const row = await db.academyPlacementRevision.findUnique({
    where: { locale_revision: { locale, revision: requested ?? head } },
  });
  if (requested && !row) throw new AcademyError(404, "notFound");
  const form = row ? editable(row) : undefined;
  const { errors, warnings } = form ? checkRoutes(form, await curriculum(db)) : { errors: [], warnings: [] };
  return { head, live, history, form, errors, warnings };
}
function editable(row: AcademyPlacementRevision) {
  const data = { ...snapshot(row) };
  delete data.routes;
  return parseForm(bankSchema, data);
}
export async function placementAdmin(actor: string, body: unknown) {
  const cmd = parseForm(command, body);
  const { locale, action } = cmd;
  const imported =
    action === "import" || action === "dryRun"
      ? importForm(cmd.zip ? await readPackage(cmd.zip) : cmd.files)
      : undefined;
  if (imported && imported.locale !== locale) throw new FormError(["locale • mismatch"]);
  return privateDb.$transaction(
    async (db) => {
      const revisions = db.academyPlacementRevision;
      if (action === "export") {
        const row = await revisions.findUnique({
          where: { locale_revision: { locale, revision: cmd.revision } },
        });
        if (!row) throw new AcademyError(404, "notFound");
        return exportForm(editable(row), cmd.privateKey);
      }
      if (action === "read") return view(db, locale, cmd.revision);
      if (action === "dryRun" && imported) {
        const { errors, warnings } = checkRoutes(imported, await curriculum(db));
        return { errors, warnings, count: imported.questions.length, version: imported.version };
      }
      await db.$queryRaw`SELECT pg_advisory_xact_lock(${catalogLock}::bigint)::text`;
      const importHash = imported
        ? createHash("sha256").update(JSON.stringify(imported)).digest("hex")
        : undefined;
      if (importHash && (await revisions.findUnique({ where: { importHash }, select: { id: true } })))
        return { ...(await view(db, locale)), unchanged: true };
      const last = await revisions.findFirst({ where: { locale }, orderBy: { revision: "desc" } });
      if ((last?.revision ?? 0) !== cmd.head) throw new AcademyError(409, "contentChanged");
      const previous = last && editable(last);
      let form: Bank, source: number | undefined;
      const published = action === "publish" || action === "rollback";
      if (imported) {
        if (last && (last.bankId !== imported.bankId || imported.version <= last.version))
          throw new FormError(["bankId / version • conflict"]);
        form = imported;
      } else if (action === "save") {
        form = cmd.form;
        if (form.locale !== locale || (last && form.bankId !== last.bankId))
          throw new FormError(["bankId / locale • mismatch"]);
        form.version = last ? last.version + Number(last.published) : 1;
        if (previous?.questions.some((q) => !form.questions.some((newQ) => newQ.id === q.id)))
          throw new FormError(["questions • archiveOnly"]);
      } else if (action === "rollback" && last) {
        const old = await revisions.findFirst({ where: { locale, revision: cmd.revision, published: true } });
        if (!old) throw new AcademyError(404, "notFound");
        source = old.revision;
        form = { ...editable(old), version: last.version + 1 };
      } else if (action === "publish" && last && previous && !last.published) {
        form = previous;
        source = last.revision;
      } else throw new AcademyError(409, "contentChanged");
      const { errors, routes } = checkRoutes(form, await curriculum(db));
      if (published && errors.length) throw new FormError(errors);
      const prior = published
        ? await revisions.findFirst({ where: { locale, published: true }, orderBy: { revision: "desc" } })
        : last;
      await revisions.create({
        data: {
          locale,
          actor,
          action,
          source,
          importHash,
          bankId: form.bankId,
          version: form.version,
          revision: cmd.head + 1,
          published,
          changedIds: changes(prior ? editable(prior) : undefined, form),
          form: published ? { ...form, routes } : form,
        },
      });
      return view(db, locale);
    },
    { timeout: 15000 },
  );
}
