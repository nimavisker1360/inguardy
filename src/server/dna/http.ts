import { getConfiguredSiteUrl } from "@/lib/deployment-url";
import {
  requireUser,
  requireAdmin,
  isAdminUser,
  isAdminPanelOnlyUser,
  ApiAuthError,
} from "@/lib/server-auth";
import { readAcademyJson } from "@/server/academy/http";
import { AcademyError } from "@/server/academy/service";
import { Issue } from "./service";
import { enabled } from "./model";
const limits = new Map<string, { end: number; n: number }>();
export async function request(
  req: Request,
  admin: boolean,
  work: (id: string, excluded: boolean, body: unknown) => Promise<unknown>,
) {
  const send = (v: unknown, status = 200) =>
    Response.json(v, {
      status,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  try {
    if (!admin && !enabled()) throw new Issue(404, "disabled");
    const user = admin ? await requireAdmin() : await requireUser();
    if (!admin && isAdminPanelOnlyUser(user)) throw new Issue(403, "role");
    if (
      req.method === "POST" &&
      req.headers.get("origin") !== new URL(getConfiguredSiteUrl()).origin
    )
      throw new Issue(403, "origin");
    const now = Date.now(),
      key = String(admin) + user.id;
    if (limits.size > 3000)
      for (const [k, v] of limits) if (v.end <= now) limits.delete(k);
    let entry = limits.get(key);
    if (!entry || entry.end <= now) {
      entry = { end: now + 60000, n: 0 };
      limits.set(key, entry);
    }
    if (++entry.n > 120) throw new Issue(429, "rate");
    return send(
      await work(
        user.id,
        isAdminUser(user) || user.email.endsWith(".test"),
        req.method === "POST"
          ? await readAcademyJson(req, admin ? 1500000 : 2048)
          : null,
      ),
    );
  } catch (e) {
    if (e instanceof Issue) return send({ error: e.message }, e.status);
    if (e instanceof ApiAuthError || e instanceof AcademyError)
      return send({ error: "denied" }, e.status);
    console.error(
      "Assessment request failed",
      e instanceof Error ? e.name : "unknown",
    );
    return send({ error: "unavailable" }, 503);
  }
}
