import { AwsClient } from "aws4fetch";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { privateHeaders } from "./media";
import { AcademyError } from "./service";

function storage() {
  const {
    ACADEMY_BUCKET_URL: base,
    ACADEMY_ACCESS_KEY_ID: accessKeyId,
    ACADEMY_SECRET_ACCESS_KEY: secretAccessKey,
    ACADEMY_REGION: region,
  } = process.env;
  if (!base || !accessKeyId || !secretAccessKey || new URL(base).protocol !== "https:")
    throw new AcademyError(503, "storageUnavailable");
  const client = new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: "s3",
    region: region || "auto",
    retries: 2,
  });
  return { client, base: base.replace(/\/$/, "") + "/managed/" };
}
export async function storeSegments(dir: string, prefix: string) {
  if (!process.env.ACADEMY_STORAGE || process.env.ACADEMY_STORAGE === "local") return "local" as const;
  if (!["s3", "r2"].includes(process.env.ACADEMY_STORAGE)) throw new AcademyError(503, "storageUnavailable");
  const { client, base } = storage();
  for (const file of await readdir(dir)) {
    if (!/^v[0-3](-\d{5}\.ts|\.key)$/.test(file)) continue;
    const result = await client.fetch(base + prefix + "/" + file, {
      method: "PUT",
      body: new Uint8Array(await readFile(join(dir, file))),
      redirect: "error",
      signal: AbortSignal.timeout(60000),
    });
    if (!result.ok) throw new AcademyError(503, "storageUnavailable");
  }
  return "object" as const;
}
export async function objectResponse(request: Request, path: string) {
  const { client, base } = storage();
  const range = request.headers.get("range");
  const result = await client.fetch(base + path, {
    method: request.method,
    redirect: "error",
    headers: range ? { Range: range } : {},
    signal: AbortSignal.timeout(30000),
  });
  if (!result.ok) throw new AcademyError(503, "storageUnavailable");
  const headers = new Headers({
    ...privateHeaders,
    "Content-Type": path.endsWith(".key") ? "application/octet-stream" : "video/mp2t",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  for (const name of ["content-length", "content-range", "accept-ranges"]) {
    const h = result.headers.get(name);
    if (h) headers.set(name, h);
  }
  return new Response(result.body, { status: result.status, headers });
}

// A licensed provider must supply both packaging and an authenticated license service.
export interface DrmProvider {
  system: "widevine" | "fairplay" | "playready";
  package(source: string, versionId: string): Promise<{ manifest: string }>;
  license(
    context: { userId: string; versionId: string; sessionId: string },
    challenge: Uint8Array,
  ): Promise<Uint8Array>;
}
