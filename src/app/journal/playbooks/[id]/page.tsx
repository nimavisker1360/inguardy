import { Workspace } from "@/components/discipline/Workspace";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Pencil } from "lucide-react";
import { getCurrentUserId } from "@/lib/server-auth";
import { readOwnedPlaybook } from "@/lib/playbooks/repository";
import { DashboardText } from "@/components/dashboard/DashboardText";
import { PlaybookStatusToggle } from "@/components/journal/PlaybookStatusToggle";

export const dynamic = "force-dynamic";

type PlaybookDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function PlaybookDetailPage({ params }: PlaybookDetailPageProps) {
  const { id } = await params;
  const userId = await getCurrentUserId();
  if (!userId) notFound();
  const playbook = await readOwnedPlaybook(userId, id);
  if (!playbook) notFound();

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Link
          href="/journal/playbooks"
          className="inline-flex items-center gap-2 text-sm text-gray-300 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          <DashboardText k="journal.playbooks.back" />
        </Link>
        <div className="flex flex-wrap gap-2">
          {!playbook.archivedAt && (
            <Link className="btn" href={"/journal/playbooks/ai?book=" + playbook.id}>
              Edit with AI
            </Link>
          )}
          {playbook.isActive && !playbook.isDraft && !playbook.archivedAt && (
            <Link className="btn" href={"/journal/checklists/run?playbook=" + playbook.id}>
              <DashboardText k="journal.checks.start" />
            </Link>
          )}
          {playbook.isActive && (
            <Link className="btn" href={"/dashboard/backtest/ai?playbookId=" + playbook.id}>
              Run Backtest
            </Link>
          )}
          {!playbook.archivedAt && !playbook.isDraft && (
            <PlaybookStatusToggle playbookId={playbook.id} isActive={playbook.isActive} />
          )}
          {!playbook.archivedAt && (
            <Link
              href={`/journal/playbooks/${playbook.id}/edit`}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-blue-500"
            >
              <Pencil className="h-4 w-4" />
              <DashboardText k="journal.playbooks.editTitle" />
            </Link>
          )}
        </div>
      </div>

      <Workspace book={playbook} />
    </div>
  );
}
