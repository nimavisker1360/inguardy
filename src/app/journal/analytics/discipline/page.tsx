import { Workspace } from "@/components/discipline/Workspace";
import "../../playbooks/playbooks.css";
export default async function DisciplinePage({
  searchParams,
}: {
  searchParams: Promise<{ accountId?: string }>;
}) {
  const { accountId } = await searchParams;
  return (
    <div className="pb-ui">
      <Workspace account={typeof accountId === "string" ? accountId : ""} />
    </div>
  );
}
