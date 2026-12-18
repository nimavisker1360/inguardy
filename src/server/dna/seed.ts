import { readFileSync } from "node:fs";
import type { PrismaClient } from "@prisma/client";
import { chart } from "./chart";
import { defaults, bank, json, type Item } from "./model";
import { valid, schema, context, diff, coverage } from "./validate";
const rows = (lang: string) =>
  readFileSync("src/server/dna/" + lang + ".txt", "utf8")
    .trim()
    .split(/\r?\n/)
    .map((r) => r.split("|"));
const pair = (en: string, fa: string) => ({ en, fa });
export function source() {
  const en = rows("en");
  const items = rows("fa").map((f, i): Item => {
    const [id, p] = f,
      e = en[i],
      k = id[0],
      n = Math.ceil(+id.slice(1) / 3);
    if (e[0] !== id) throw Error("row " + i);
    const base = {
      id,
      slot: k + n,
      active: true,
      prompt: pair(e[1], p),
      difficulty: k === "T" && n > 2 ? "applied" : "basic",
    };
    if ("ED".includes(k)) {
      const fa = [
        "هیچ‌بار",
        "۱ بار",
        "۲ یا ۳ بار",
        "۴ یا ۵ بار",
        "کمتر از ۵ معامله دارم یا مطمئن نیستم",
      ];
      return {
        ...base,
        difficulty: "self",
        prompt: pair(
          "Think of your last 5 closed trades, including demo trades. " + e[1],
          "به ۵ معامله بسته اخیرت، شامل دمو، فکر کن. " + p,
        ),
        options: [
          "Never",
          "Once",
          "2 or 3 times",
          "4 or 5 times",
          "I have fewer than 5 trades or I’m unsure",
        ].map((s, j) => ({ id: "f" + j, text: pair(s, fa[j]) })),
        tag: f[2],
        points: k === "E" ? [100, 75, 40, 0, null] : [0, 25, 60, 100, null],
      };
    }
    const options = f.slice(2, 6).map((s, j) => ({
      id: k === "P" ? context[n - 1][j] : "ABCD"[j],
      text: pair(e[j + 2], s),
    }));
    if (k === "P") return { ...base, options };
    options.push({ id: "unknown", text: pair("I don’t know", "نمی‌دانم") });
    return {
      ...base,
      options,
      correct: f[6],
      reason: pair(e[6], f[7]),
      ...(k === "T" ? { lesson: f[8], chart: chart(f[9], i + 1) } : {}),
    };
  });
  const form = valid({ rules: defaults, items });
  if (items.length !== 45 || Object.values(coverage(form)).some((n) => n !== 3))
    throw Error("source");
  return form;
}
export async function seed(db: PrismaClient, write = false) {
  const form = source();
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(172715)`;
    const prev = await tx.dnaRevision.findFirst({
      where: { bank },
      orderBy: { id: "desc" },
    });
    const delta = diff(prev ? schema.parse(prev.form) : undefined, form);
    if (!prev && write)
      await tx.dnaRevision.create({
        data: { bank, actor: "seed", action: "draft", form: json(form) },
      });
    const lessons = await tx.academyLesson.findMany({
      where: { course: { slug: "inguardy-technical-analysis" } },
      select: { sourceId: true, published: true },
    });
    return {
      inserted: !prev && write ? 45 : 0,
      delta,
      coverage: coverage(form),
      unmatched: [
        ...new Set(
          form.items.flatMap((q) =>
            q.lesson && !lessons.some((l) => l.sourceId === q.lesson)
              ? [q.lesson]
              : [],
          ),
        ),
      ],
    };
  });
}
