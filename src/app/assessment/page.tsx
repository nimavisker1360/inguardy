import {canAccessFeature} from "@/server/entitlements"
import { SandboxBadge } from "@/components/subscription/SandboxBadge";
import { redirect, notFound } from "next/navigation";
import { getCurrentUser, isAdminPanelOnlyUser } from "@/lib/server-auth";
import { enabled } from "@/server/dna/model";
import { resolveAvailableLanguage } from "@/lib/language-preferences";
import { Workspace } from "@/components/dna/Workspace";
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; lang?: string }>;
}) {
  if (!enabled()) notFound();
  const { id, lang: requested } = await searchParams;
  const lang = resolveAvailableLanguage(requested);
  const dest =
    "/assessment" +
    (id || lang === "fa" ? "?" : "") +
    new URLSearchParams({
      ...(id ? { id } : {}),
      ...(lang === "fa" ? { lang } : {}),
    });
  const user = await getCurrentUser();
  if (!user) redirect("/login?redirect=" + encodeURIComponent(dest));
  if (isAdminPanelOnlyUser(user)) redirect("/admin/academy/assessment");
  if(!await canAccessFeature(user.id,'dna'))notFound()
  return <><SandboxBadge/><Workspace initialId={id} persian={lang === "fa"} /></>;
}
