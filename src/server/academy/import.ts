const moduleTitles = [
  "Foundations of Trading",
  "Market Structure",
  "Retail Liquidity",
  "Order Blocks & Order Flow",
  "Inducement",
  "Trap Zones",
  "Internal Liquidity Point",
  "Navigating Price",
  "Setup Grading",
  "Entry Models",
  "Gold in the London Session",
];
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { parse, type DefaultTreeAdapterMap } from "parse5";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { sourceFiles, sourceStatuses, technicalCourseId } from "@/lib/academy/production";
import { AcademyError, catalogLock } from "./service";

type SourceName = (typeof sourceFiles)[number];
type SourceDocuments = Partial<Record<SourceName, string>>;
type HtmlNode = DefaultTreeAdapterMap["node"];
type Article = { title: string; text: string };
const maxFileBytes = 2 * 1024 * 1024;
export const importRequest = z.object({
  documents: z.partialRecord(z.enum(sourceFiles), z.string().max(maxFileBytes)).default({}),
  digest: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});
const sourceRow = z.preprocess(
  (value) => {
    if (!value || typeof value !== "object") return value;
    const row = value as Record<string, unknown>;
    return { ...row, lessonId: row.lessonId ?? row.id };
  },
  z.object({
    moduleId: z.union([z.number().int(), z.string()]).optional(),
    moduleTitle: z.string().trim().min(1).max(160).optional(),
    lessonId: z
      .string()
      .trim()
      .regex(/^(?:[1-9]|1[01])\.\d+[a-z]?$/),
    nextLessonId: z.string().trim().nullable().optional(),
    title: z
      .union([
        z.string().trim().max(160),
        z.object({ en: z.string().trim().max(160), fa: z.string().trim().max(160) }),
      ])
      .optional(),
    sourceStatus: z.string().trim().max(100).optional(),
    status: z.string().trim().max(100).optional(),
  }),
);
const hidden = new Set(["script", "style", "template", "noscript", "iframe", "svg", "object"]);
const blocks = new Set(["p", "div", "li", "br", "h1", "h2", "h3", "h4", "h5", "h6", "section", "pre"]);

function htmlText(node: HtmlNode, skip?: HtmlNode): string {
  if (node === skip) return "";
  if ("value" in node && node.nodeName === "#text") return node.value;
  if ("tagName" in node && (hidden.has(node.tagName) || node.attrs.some(({ name }) => name === "hidden")))
    return "";
  const children = "childNodes" in node ? node.childNodes.map((child) => htmlText(child, skip)).join("") : "";
  return blocks.has(node.nodeName) ? "\n" + children + "\n" : children;
}

function descendants(node: HtmlNode, match: (node: HtmlNode) => boolean): HtmlNode[] {
  if (match(node)) return [node];
  if ("tagName" in node && hidden.has(node.tagName)) return [];
  return "childNodes" in node ? node.childNodes.flatMap((child) => descendants(child, match)) : [];
}

export function extractArticles(html: string): Article[] {
  return descendants(parse(html), (node) => node.nodeName === "article").map((article) => {
    const heading = descendants(article, (node) => /^h[1-6]$/.test(node.nodeName))[0];
    return { title: heading ? htmlText(heading).trim() : "", text: htmlText(article, heading).trim() };
  });
}

function normalize(value: string) {
  return value
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/(^|\n)\s*(?:[-+*]|\d+[.)])\s+/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function compareTranscript(articles: Article[], markdown: string) {
  const sections: Article[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const header = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (header) sections.push({ title: header[1], text: "" });
    else if (sections.length) sections[sections.length - 1].text += line + "\n";
  }
  if (sections.length === 11 && !sections[0].text.trim()) sections.shift();
  const differences: string[] = [];
  if (articles.length !== 10 || sections.length !== 10)
    differences.push("Expected 10 sections; HTML=" + articles.length + ", Markdown=" + sections.length);
  articles.forEach((article, i) => {
    const section = sections[i];
    if (!section || normalize(article.title) !== normalize(section.title))
      differences.push("Section " + (i + 1) + ": heading differs");
    if (!section || normalize(article.text) !== normalize(section.text))
      differences.push("Section " + (i + 1) + ": text differs");
  });
  return differences;
}

async function filesWithFallback(uploaded: SourceDocuments) {
  const documents = { ...uploaded };
  const directory = process.env.ACADEMY_IMPORT_DIR;
  if (!directory || !isAbsolute(directory)) return documents;
  for (const name of sourceFiles) {
    if (documents[name] !== undefined) continue;
    const path = join(directory, name);
    try {
      const file = await stat(path);
      if (!file.isFile() || file.size > maxFileBytes) throw new AcademyError(413, "invalidSourceFile");
      documents[name] = await readFile(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return documents;
}

function readJson(value: string | undefined) {
  try {
    return value ? (JSON.parse(value.replace(/^\uFEFF/, "")) as unknown) : undefined;
  } catch {
    return null;
  }
}

export function inspectDocuments(documents: SourceDocuments) {
  const missing = sourceFiles.filter((name) => !documents[name]?.trim());
  const digest = createHash("sha256")
    .update(JSON.stringify(sourceFiles.map((file) => documents[file] ?? null)))
    .digest("hex");
  const problems: string[] = [];
  const warnings: string[] = [];
  const order = z
    .object({ rows: z.array(sourceRow).max(100) })
    .safeParse(readJson(documents[sourceFiles[0]]));
  if (!order.success)
    for (const issue of order.error.issues) {
      const index = Number(issue.path[1]);
      const row = (readJson(documents[sourceFiles[0]]) as { rows?: { id?: string; lessonId?: string }[] })
        ?.rows?.[index];
      problems.push(
        sourceFiles[0] +
          " · " +
          (row?.lessonId ?? row?.id ?? "unknown") +
          " · " +
          issue.path.join(".") +
          " · " +
          issue.message,
      );
    }
  const moduleIndex = readJson(documents[sourceFiles[2]]);
  if (documents[sourceFiles[2]] && (!moduleIndex || typeof moduleIndex !== "object"))
    problems.push("Module 3 index is not valid JSON.");
  const articles31 = extractArticles(documents[sourceFiles[3]] ?? "");
  const articles32 = extractArticles(documents[sourceFiles[4]] ?? "");
  if (documents[sourceFiles[3]] && !articles31.length)
    problems.push("Lesson 3.1 preview contains no article elements.");
  if (documents[sourceFiles[4]] && !articles32.length)
    problems.push("Lesson 3.2 preview contains no article elements.");
  const transcript = documents[sourceFiles[5]];
  const differences =
    documents[sourceFiles[4]] && transcript ? compareTranscript(articles32, transcript) : null;
  const rows = (order.data?.rows ?? []).map((row) => {
    const raw = (row.sourceStatus ?? row.status ?? "UNKNOWN").toUpperCase().replace(/[ -]/g, "_");
    const status = sourceStatuses.find((value) => value === raw) ?? "UNKNOWN";
    const moduleNumber = Number(row.lessonId.split(".")[0]);
    if (
      row.moduleId !== undefined &&
      Number(String(row.moduleId).replace(/^(?:module|m)[-_ ]?/i, "")) !== moduleNumber
    )
      problems.push(sourceFiles[0] + " · " + row.lessonId + " · moduleId conflicts with lesson ID.");
    const title =
      typeof row.title === "string" ? { en: row.title, fa: "" } : (row.title ?? { en: row.lessonId, fa: "" });
    return { ...row, title, moduleNumber, sourceStatus: status, nextLessonId: row.nextLessonId ?? null };
  });
  if (order.success) {
    if (new Set(rows.map(({ lessonId }) => lessonId)).size !== rows.length)
      problems.push(
        sourceFiles[0] +
          " · " +
          rows.find((r, i) => rows.findIndex((x) => x.lessonId === r.lessonId) !== i)?.lessonId +
          " · Duplicate lesson ID.",
      );
    const technical = rows.filter(({ moduleNumber }) => moduleNumber >= 2);
    const introductory = rows.filter(({ moduleNumber }) => moduleNumber === 1);
    for (const path of [introductory, technical]) {
      path.forEach((row, i) => {
        const next = path[i + 1]?.lessonId ?? null;
        if (row.nextLessonId !== next)
          problems.push(sourceFiles[0] + " · " + row.lessonId + " · Expected nextLessonId " + String(next));
      });
    }
    if (technical.length !== 43 || technical.at(-1)?.lessonId !== "11.5")
      problems.push(sourceFiles[0] + " · Modules 2–11 must contain 43 rows ending at 11.5.");
    if (new Set(technical.map(({ moduleNumber }) => moduleNumber)).size !== 10)
      problems.push(sourceFiles[0] + " · The production order must include every module from 2 to 11.");
  }
  return {
    digest,
    missing,
    problems,
    warnings,
    differences,
    rows,
    articles31,
    articles32,
    nextProductionLessonId: rows.find((r) => r.sourceStatus === "PLANNED")?.lessonId ?? null,
  };
}

export async function importProduction(input: z.infer<typeof importRequest>) {
  const documents = await filesWithFallback(input.documents);
  const report = inspectDocuments(documents);
  if (!input.digest) return report;
  if (report.digest !== input.digest) throw new AcademyError(409, "importChanged");
  if (report.problems.length || report.differences?.length) throw new AcademyError(422, "importInvalid");
  const result = await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(${catalogLock}::bigint)::text`;
      const resolveCourse = async (technical: boolean, fallback: string) => {
        const ids = report.rows.filter((r) => (r.moduleNumber !== 1) === technical).map((r) => r.lessonId);
        const matches = await tx.academyCourse.findMany({
          where: { OR: [{ id: fallback }, { lessons: { some: { sourceId: { in: ids } } } }] },
          select: { id: true },
        });
        if (matches.length > 1)
          throw new AcademyError(409, "Ambiguous course for production order. Check duplicate lesson IDs.");
        return matches[0]?.id ?? fallback;
      };
      const technical = await resolveCourse(true, technicalCourseId),
        intro = await resolveCourse(false, "introductory");
      const course = await tx.academyCourse.upsert({
        where: { id: technical },
        update: {},
        create: { id: technical, titleEn: "Technical Course", titleFa: "دورهٔ تکنیکال" },
      });
      if (documents[sourceFiles[1]] || documents[sourceFiles[2]]) {
        await tx.academyCourse.update({
          where: { id: course.id },
          data: {
            source: {
              ...((course.source as Record<string, string> | null) ?? {}),
              ...(documents[sourceFiles[1]] ? { orderMarkdown: documents[sourceFiles[1]] } : {}),
              ...(documents[sourceFiles[2]]
                ? { module3Index: readJson(documents[sourceFiles[2]]) ?? null }
                : {}),
            },
          },
        });
      }
      let position = (await tx.academyLesson.aggregate({ _max: { position: true } }))._max.position ?? 0;
      let created = 0;
      for (const row of report.rows) {
        const courseId = row.moduleNumber === 1 ? intro : course.id;
        if (courseId === "introductory") {
          await tx.academyCourse.upsert({
            where: { id: courseId },
            update: {},
            create: { id: courseId, titleEn: "Introductory Module", titleFa: "ماژول مقدماتی" },
          });
        }
        await tx.academyModule.upsert({
          where: { courseId_number: { courseId, number: row.moduleNumber } },
          update: {},
          create: {
            courseId,
            number: row.moduleNumber,
            sort: row.moduleNumber,
            title: row.moduleTitle ?? moduleTitles[row.moduleNumber - 1] ?? "Module " + row.moduleNumber,
          },
        });
        const articles =
          row.lessonId === "3.1" ? report.articles31 : row.lessonId === "3.2" ? report.articles32 : [];
        const sourceContent = articles.length
          ? {
              articles,
              transcriptVerified: row.lessonId === "3.2" && report.differences?.length === 0,
            }
          : undefined;
        const existing = await tx.academyLesson.findUnique({
          where: { courseId_sourceId: { courseId, sourceId: row.lessonId } },
        });
        if (existing) {
          const verified = (existing.sourceContent as { transcriptVerified?: boolean } | null)
            ?.transcriptVerified;
          const useSource =
            sourceContent && (!existing.sourceContent || (sourceContent.transcriptVerified && !verified));
          const useStatus = existing.sourceStatus !== row.sourceStatus && row.sourceStatus !== "UNKNOWN";
          if (useSource || useStatus)
            await tx.academyLesson.update({
              where: { id: existing.id },
              data: {
                sourceContent: useSource ? sourceContent : undefined,
                sourceStatus: useStatus ? row.sourceStatus : undefined,
              },
            });
          continue;
        }
        await tx.academyLesson.create({
          data: {
            position: ++position,
            courseId,
            sourceId: row.lessonId,
            moduleNumber: row.moduleNumber,
            sourceStatus: row.sourceStatus,
            nextLessonId: row.nextLessonId,
            sourceContent,
            titleEn: row.title.en,
            titleFa: row.title.fa,
            watchPercent: 100,
          },
        });
        created++;
      }
      return { created, existing: report.rows.length - created };
    },
    { timeout: 20000 },
  );
  return { ...report, result };
}
