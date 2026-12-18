import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/server-auth";
import { dashboard, GrowthError } from "@/server/growth";
import Plan from "./Plan";
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ history?: string }>;
}) {
  const user = await requireUser();
  const { history } = await searchParams;
  if (
    history &&
    (!/^[a-f0-9-]{36}$/.test(history) || typeof history !== "string")
  )
    notFound();
  const data = await dashboard(user.id, history || undefined).catch((e) => {
    if (e instanceof GrowthError) {
      if (e.status === 404) notFound();
      redirect("/premium?reason=feature");
    }
    throw e;
  });
  return (
    <Plan
      key={
        (data.plan?.id ?? "new") + "-" + data.plan?.version + "-" + data.today
      }
      data={data}
    />
  );
}
