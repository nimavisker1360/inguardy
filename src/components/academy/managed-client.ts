export async function academyRequest<T = unknown>(
  url: string,
  method = "GET",
  body?: unknown,
  keepalive = false,
): Promise<T> {
  const response = await fetch(url, {
    method,
    cache: "no-store",
    keepalive,
    ...(body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  }).catch(() => {
    throw new Error(navigator.onLine ? "requestFailed" : "offline");
  });
  const data = await response.json().catch(() => {
    throw new Error("requestFailed");
  });
  if (!response.ok) throw new Error(data.code ?? "requestFailed");
  return data;
}

export async function uploadAcademyAsset(
  id: string,
  kind: "cover" | "captions",
  file: File,
  signal?: AbortSignal,
  language = "en",
) {
  const response = await fetch(
    "/api/admin/academy/managed/version/" + id + "/" + kind + "?language=" + encodeURIComponent(language),
    { method: "PUT", headers: /\.srt$/i.test(file.name) ? { "x-subtitle": "srt" } : {}, body: file, signal },
  );
  const value = await response.json();
  if (!response.ok) throw new Error(value.code ?? "requestFailed");
}
