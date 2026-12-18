import { getSession } from "@/lib/server-auth";
import { SandboxSync } from "./SandboxSync";
import { registry } from "@/server/payments/whop-sandbox/store";
import { personalSandbox } from "@/server/payments/whop-sandbox/personal";
export async function SandboxBadge() {
  const session = await getSession();
  const owner=session && personalSandbox(session.user.id);
  if(!owner)return null;
  return (
    <div
      dir="ltr"
      className="relative z-30 mx-auto my-2 w-fit rounded-full border border-amber-400/60 bg-amber-50 px-3 py-1 text-center text-[10px] font-bold tracking-wider text-amber-900 shadow-sm dark:bg-amber-950 dark:text-amber-100"
    >
      <SandboxSync initial={registry()!.version(owner)} />
      SANDBOX MODE {"\u2014"} NO REAL MONEY
    </div>
  );
}
