import { notFound } from "next/navigation";
import { getCurrentUserId } from "@/lib/server-auth";
import { readOwnedPlaybook } from "@/lib/playbooks/repository";
import { PlaybookForm } from "@/components/journal/PlaybookForm";

export const dynamic = "force-dynamic";

type EditPlaybookPageProps = {
  params: Promise<{ id: string }>;
};

export default async function EditPlaybookPage({ params }: EditPlaybookPageProps) {
  const { id } = await params;
  const userId = await getCurrentUserId();
  if (!userId) notFound();
  const playbook = await readOwnedPlaybook(userId, id);
  if (!playbook) notFound();

  return <PlaybookForm playbook={playbook} />;
}
