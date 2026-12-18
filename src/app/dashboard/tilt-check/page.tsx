import { toolOwner } from "@/server/plan-tools";
import { TiltCheck } from "./TiltCheck";

export default async function Page() {
  await toolOwner();
  return <TiltCheck />;
}
