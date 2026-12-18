import { AdminBank } from "@/components/dna/AdminBank";
import { getCurrentUser, isAdminUser } from "@/lib/server-auth";
import { redirect } from "next/navigation";
export default async function Page() {
  const user = await getCurrentUser();
  if (!user || !isAdminUser(user))
    redirect(user ? "/dashboard" : "/login?redirect=/admin/academy/assessment");
  return <AdminBank />;
}
