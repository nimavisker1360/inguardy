import { allowed } from "@/lib/entitlements";
import { getUserEntitlements } from "./entitlements";
import { journal } from "./discipline/data";
import { dayMs } from "@/lib/discipline/analytics";
import { review } from "@/lib/mentor";
import { metrics, nextLesson } from "./growth";
import { priorities } from "@/lib/growth";
import { readAiAllowance } from "./ai/daily-quota";
export async function mentor(id: string) {
  if (process.env.INGUARDY_MENTOR !== "true") return null;
  const a = await getUserEntitlements(id);
  if (a.sku.startsWith("COACH_") && allowed(a.rights, "coach"))
    return { preview: true as const };
  if (!a.sku.startsWith("FULL_PATH_") || !allowed(a.rights, "mentor"))
    return null;
  const now = new Date();
  const [{ all }, m, lesson, usage] = await Promise.all([
    journal(id, undefined, new Date(+now - 30 * dayMs)),
    metrics(id, now),
    allowed(a.rights, "path") ? nextLesson(id) : null,
    readAiAllowance(id),
  ]);
  return {
    preview: false as const,
    windows: [7, 30].map((days) => review(all, +now, days)),
    history: [3, 2, 1, 0].map((i) => review(all, +now - i * 7 * dayMs, 7)),
    m,
    focus: priorities(m)[0],
    lesson,
    cost: usage.weights?.["AI Trading Mentor"] ?? 1,
  };
}
