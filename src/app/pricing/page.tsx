import { SandboxBadge } from "@/components/subscription/SandboxBadge";
import {Billing} from "@/components/subscription/Billing";
import { enabled as dnaEnabled } from "@/server/dna/model";
import { whopEnabled } from "@/lib/billing";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";
export default function PricingRedirectPage() {
  if (whopEnabled()) return <><SandboxBadge/><Billing assessment={dnaEnabled()} /></>;
  redirect("/premium");
}
