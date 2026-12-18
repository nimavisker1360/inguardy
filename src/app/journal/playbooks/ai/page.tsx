import { templateChoices } from "@/lib/checklists/choices";
import { redirect, notFound } from "next/navigation";
import { getSession } from "@/lib/server-auth";
import { prisma } from "@/lib/prisma";
import { visibleTemplates } from "@/lib/checklists/api";
import { AiPlaybookStudio } from "@/components/journal/AiPlaybookStudio";
import { commitSchema } from "@/lib/playbooks/blueprint";
export const dynamic = "force-dynamic";
export default async function Studio({
  searchParams,
}: {
  searchParams: Promise<{ book?: string; run?: string; mode?: string }>;
}) {
  const userId = (await getSession())?.user.id;
  if (!userId) redirect("/login");
  const p = await searchParams;
  const [books, templates] = await Promise.all([
    prisma.playbookStrategy.findMany({
      where: { userId, archivedAt: null },
      select: { name: true, id: true, version: true },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.checklistTemplate.findMany({
      where: { ...visibleTemplates(userId), isActive: true },
      select: { id: true, title: true, userId: true, libraryKey: true },
      orderBy: { title: "asc" },
    }),
  ]);
  if (p.book && !books.some((b) => b.id === p.book)) notFound();
  const mode = commitSchema.shape.mode.safeParse(p.mode);
  const initial = p.run && mode.success ? mode.data : p.book ? "version" : "new";
  return (
    <AiPlaybookStudio
      key={JSON.stringify(p)}
      initial={initial}
      bookId={p.book}
      runId={p.run}
      books={books}
      templates={templateChoices(templates)}
    />
  );
}
