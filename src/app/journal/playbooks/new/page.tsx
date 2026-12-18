import { PlaybookForm } from "@/components/journal/PlaybookForm";

export const dynamic = "force-dynamic";
export default async function NewPlaybookPage({
  searchParams,
}: {
  searchParams: Promise<{ templates?: string }>;
}) {
  return <PlaybookForm openTemplates={(await searchParams).templates === "1"} />;
}
