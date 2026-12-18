import { redirect, notFound } from "next/navigation";
import { getCurrentUserId } from "@/lib/server-auth";
import { prisma } from "@/lib/prisma";
import { visibleTemplates } from "@/lib/checklists/api";
import { bookFilter } from "@/lib/checklists/repository";
import type { Rule } from "@/lib/checklists/run";
import { ChecklistRunner, Setup } from "@/components/journal/ChecklistRunner";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    id?: string;
    account?: string;
    symbol?: string;
    direction?: string;
    frame?: string;
    playbook?: string;
    template?: string;
  }>;
}) {
  const userId = await getCurrentUserId();
  if (!userId) redirect("/login");
  const params = await searchParams;
  if (typeof params.id === "string") {
    const run = await prisma.checklistRun.findFirst({ where: { id: params.id, userId } });
    if (!run) notFound();
    return (
      <ChecklistRunner
        key={run.id}
        initial={{
          ...run,
          checkedAt: run.checkedAt?.toISOString(),
          entryAt: run.entryAt?.toISOString(),
          rules: run.rules as Rule[],
          updatedAt: run.updatedAt.toISOString(),
        }}
      />
    );
  }
  const [accounts, books, templates] = await Promise.all([
    prisma.tradingAccount.findMany({ where: { userId }, select: { id: true, name: true } }),
    prisma.playbookStrategy.findMany({
      where: bookFilter(userId),
      select: {
        id: true,
        name: true,
        symbols: true,
        timeframes: true,
        direction: true,
        sessionFilter: true,
        checklistLinks: {
          orderBy: { sortOrder: "asc" },
          select: { checklistTemplateId: true, stage: true, isDefault: true },
        },
      },
      orderBy: { name: "asc" },
    }),
    prisma.checklistTemplate.findMany({
      where: { isActive: true, ...visibleTemplates(userId) },
      select: { id: true, title: true, isDefault: true, userId: true, libraryKey: true },
      orderBy: [{ isDefault: "desc" }, { title: "asc" }],
    }),
  ]);
  return <Setup accounts={accounts} books={books} templates={templates} params={params} />;
}
