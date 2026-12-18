import { redirect } from "next/navigation";
import { getCurrentUser, isAdminUser } from "@/lib/server-auth";
import Sandbox from "./Sandbox";
export default async function WhopSandboxPage() {
  const user = await getCurrentUser();
  if (!user || !isAdminUser(user))
    redirect(
      user ? "/dashboard" : "/login?redirect=/admin/payments/whop-sandbox",
    );
  return <Sandbox />;
}
