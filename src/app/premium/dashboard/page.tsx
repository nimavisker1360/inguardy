import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/server-auth";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { PaymentWelcome } from "@/components/dashboard/PaymentWelcome";
import {
  dashboardReceipt,
  sandboxDisplay,
} from "@/server/payments/dashboard-receipt";


// Active testers use the same dashboard as subscribers. Other receipts stay read-only.
export default async function ReceiptDashboard({
  searchParams,
}: {
  searchParams: Promise<{ receipt?: string }>;
}) {
  const { receipt } = await searchParams;
  if (receipt !== undefined && typeof receipt !== "string")
    redirect("/premium");
  const user = await getCurrentUser();
  if (!user)
    redirect(
      "/login?redirect=" +
        encodeURIComponent(
          receipt
            ? "/dashboard/home?receipt=" + encodeURIComponent(receipt)
            : "/dashboard/home",
        ),
    );
  const now = Date.now();
  const simulation = sandboxDisplay(user.id, now);
  if(simulation)redirect("/dashboard/home?receipt="+encodeURIComponent(receipt??simulation.key));
  if (!receipt)
    redirect("/premium?reason=subscription-required");
  const data = await dashboardReceipt(user.id, receipt);
  if (!data) redirect("/premium");
  return (
    <DashboardShell
      userName={user.name}
      userId={user.id}
      userEmail={user.email}
    >
      <h1 className="mb-5 text-2xl font-bold">Dashboard</h1>
      <PaymentWelcome userId={user.id} receipt={data} expanded />
    </DashboardShell>
  );
}
