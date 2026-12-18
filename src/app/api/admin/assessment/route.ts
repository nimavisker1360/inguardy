import { request } from "@/server/dna/http";
import { manage, inspect } from "@/server/dna/admin";
export function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  return request(req, true, () =>
    inspect(
      Number(params.get("id")),
      Math.max(1, Math.min(3650, Number(params.get("days")) || 30)),
    ),
  );
}
export function POST(req: Request) {
  return request(req, true, (id, _, body) => manage(id, body));
}
