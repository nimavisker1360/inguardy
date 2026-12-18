"use client";
import { useState, useEffect } from "react";
import { type Config, intraday, configSchema } from "@/lib/market-history";
import { Panel, control, activeControl, muted } from "./shared";
type Info = {
  config: Config;
  online: string;
  plans: { id: string; name: string }[];
  size: string;
  db: { provider: string; symbol: string; frame: string; total: number; first: string; last: string }[];
  quality: {
    provider: string;
    symbol: string;
    timeframe: string;
    start: string;
    end: string;
    count: number;
    missing: number;
    quality: string;
  }[];
  jobs: {
    id: string;
    symbol: string;
    timeframe: string;
    status: string;
    error: string | null;
    purpose: string;
    attempt: number;
  }[];
  usage: {
    totalToday: number;
    minuteLeft: number | null;
    limits: { minute: number; day: number };
    usage: { plan: string; dailyLimit: number | null; dailyUsed: number | null } | null;
  };
};
const url = "/api/admin/market-history";
async function request(method = "GET", body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error ?? "Could not access history.");
  return data;
}
export function HistoryAdmin() {
  const [info, setInfo] = useState<Info>(),
    [draft, setDraft] = useState<Config>(),
    [notice, setNotice] = useState(""),
    [i, select] = useState(0),
    [frame, setFrame] = useState<string>("M5"),
    [from, start] = useState(""),
    [through, end] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    request()
      .then((v: Info) => {
        setInfo(v);
        setDraft(v.config);
      })
      .catch(() => setNotice("History unavailable."));
  }, []);
  async function send(method: string, body?: unknown) {
    setBusy(true);
    try {
      await request(method, body);
      const next = await request();
      setInfo(next);
      if (method === "PUT") setDraft(next.config);
      setNotice(method === "PUT" ? "Settings saved." : "Status refreshed.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }
  if (!info || !draft) return <p>{notice}</p>;
  const c = draft,
    e = c.entries[i],
    u = info.usage;
  const patch = (x: Partial<Config>) => setDraft({ ...c, ...x });
  const change = (x: Partial<typeof e>) =>
    patch({ entries: c.entries.map((row, n) => (n === i ? { ...row, ...x } : row)) });
  const fields = [
    "commercial",
    "storage",
    "temporary",
    "shared",
    "charts",
    "derived",
    "rawExport",
    "redistribution",
    "attribution",
  ] as const;
  return (
    <Panel
      title="Market Data Management"
      aside={
        <button type="button" className={control} disabled={busy} onClick={() => void send("GET")}>
          Refresh
        </button>
      }
    >
      <div className="space-y-4 text-sm" dir="ltr">
        <p>
          {new Set(info.db.map((d) => d.symbol)).size} instruments ·{" "}
          {info.db.reduce((n, d) => n + d.total, 0).toLocaleString()} candles · {info.size}
        </p>
        <p>
          Twelve Data · {u.usage?.plan ?? "Not checked"} · {info.online} · {u.totalToday} reserved today ·{" "}
          {u.minuteLeft ?? "—"} credits left this minute · provider daily usage {u.usage?.dailyUsed ?? "—"} /{" "}
          {u.usage?.dailyLimit ?? "—"}
        </p>
        <details>
          <summary>Historical coverage and quality</summary>
          {info.db.map((d) => (
            <p key={d.provider + d.symbol + d.frame}>
              {d.provider} · {d.symbol} {d.frame} · {d.total} · {d.first.slice(0, 10)} → {d.last.slice(0, 10)}
            </p>
          ))}
          <hr />
          {info.quality.map((d, k) => (
            <p key={k}>
              {d.provider} · {d.symbol} {d.timeframe} · {d.start.slice(0, 10)} → {d.end.slice(0, 10)} (exclusive) ·{" "}
              {d.quality} · {d.count} bars · {d.missing} missing
            </p>
          ))}
        </details>
        <div className="flex flex-wrap gap-3">
          <label>
            Default{" "}
            <select
              className={control}
              value={c.preferred}
              onChange={(ev) => patch({ preferred: ev.target.value as Config["preferred"] })}
            >
              <option>reference</option>
              <option>twelve</option>
              <option>fxArchive</option>
            </select>
          </label>
          {(["minute", "daily"] as const).map((k) => (
            <label key={k}>
              Credits · {k}{" "}
              <input
                className={control + " w-24"}
                type="number"
                min={1}
                value={c[k] ?? ""}
                placeholder={String(k === "minute" ? u.limits.minute : u.limits.day)}
                onChange={(ev) => patch({ [k]: ev.target.value ? +ev.target.value : undefined })}
              />
            </label>
          ))}
        </div>
        {(["reference", "twelve", "fxArchive"] as const).map((p) => (
          <details key={p}>
            <summary>{p} · License and retention</summary>
            <p className={muted}>
              Enable only documented rights. Twelve Data also requires server approval and plan verification.
            </p>
            <div className="flex flex-wrap gap-3">
              {fields.map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    disabled={p !== "twelve" && k === "attribution"}
                    checked={c[p][k]}
                    onChange={(ev) => patch({ [p]: { ...c[p], [k]: ev.target.checked } })}
                  />{" "}
                  {k}
                </label>
              ))}
            </div>
            <label>
              Attribution{" "}
              <input
                className={control + " w-full"}
                disabled={p !== "twelve"}
                value={c[p].credit}
                onChange={(ev) => patch({ [p]: { ...c[p], credit: ev.target.value } })}
              />
            </label>
            {p === "twelve" &&
              (["ttl", "retentionDays"] as const).map((k) => (
                <label key={k}>
                  {k === "ttl" ? "Temporary seconds" : "Storage days (0 = indefinite)"}{" "}
                  <input
                    type="number"
                    min="0"
                    className={control + " w-28"}
                    value={c[p][k]}
                    onChange={(ev) => patch({ [p]: { ...c[p], [k]: +ev.target.value } })}
                  />
                </label>
              ))}
          </details>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          <select className={control} value={i} onChange={(ev) => select(+ev.target.value)}>
            {c.entries.map((x, n) => (
              <option value={n} key={n}>
                {x.provider} · {x.symbol}
              </option>
            ))}
          </select>
          {intraday.map((f) => (
            <label key={f}>
              <input
                type="checkbox"
                checked={e.frames.includes(f)}
                onChange={(ev) =>
                  change({ frames: ev.target.checked ? [...e.frames, f] : e.frames.filter((x) => x !== f) })
                }
              />{" "}
              {f}
            </label>
          ))}
          {e.provider === "twelve" && (
            <label>
              Sync minutes (0 off){" "}
              <input
                type="number"
                min={0}
                className={control + " w-24"}
                value={e.autoMinutes}
                onChange={(ev) => change({ autoMinutes: +ev.target.value })}
              />
            </label>
          )}
        </div>
        <p className={muted}>Clear all frames to disable a symbol. Save before starting a job.</p>
        <details>
          <summary>Simulation profile and sessions · {e.symbol}</summary>
          <textarea
            key={i}
            className={control + " h-72 w-full font-mono"}
            defaultValue={JSON.stringify(e.profile, null, 2)}
            onBlur={(ev) => {
              try {
                change({ profile: JSON.parse(ev.target.value) });
              } catch {
                setNotice("Invalid profile JSON. Changes not applied.");
              }
            }}
          />
        </details>
        <details>
          <summary>Subscription limits</summary>
          <p className={muted}>
            Optional per plan. Leave blank to inherit current limits. AI allowances are also subject to the existing
            account quota.
          </p>
          {info.plans.map((p) => {
            const l = c.plans[p.id] ?? {};
            const update = (v: object) => patch({ plans: { ...c.plans, [p.id]: { ...l, ...v } } });
            return (
              <fieldset key={p.id} className="my-3 flex flex-wrap gap-3">
                <legend>{p.name}</legend>
                {(["days", "runs", "concurrent", "candles", "ai"] as const).map((k) => (
                  <label key={k}>
                    {k}{" "}
                    <input
                      type="number"
                      className={control + " w-24"}
                      value={l[k] ?? ""}
                      onChange={(ev) => update({ [k]: ev.target.value ? +ev.target.value : undefined })}
                    />
                  </label>
                ))}
                {(["symbols", "frames"] as const).map((k) => (
                  <label key={k}>
                    {k}{" "}
                    <input
                      className={control}
                      placeholder="Comma separated"
                      defaultValue={l[k]?.join(",")}
                      onBlur={(ev) =>
                        update({
                          [k]: ev.target.value.trim() ? ev.target.value.trim().toUpperCase().split(/[, ]+/) : undefined,
                        })
                      }
                    />
                  </label>
                ))}
                {(["advanced", "replay"] as const).map((k) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={l[k] !== false}
                      onChange={(ev) => update({ [k]: ev.target.checked })}
                    />{" "}
                    {k}
                  </label>
                ))}
              </fieldset>
            );
          })}
        </details>
        <button
          type="button"
          className={control + " " + activeControl}
          disabled={busy}
          onClick={() => {
            const parsed = configSchema.safeParse(c);
            if (parsed.success) void send("PUT", parsed.data);
            else setNotice("Check " + parsed.error.issues[0].path.join("."));
          }}
        >
          Save history settings
        </button>
        <p role="status">{notice}</p>
        <div className="flex flex-wrap gap-2">
          <select value={frame} className={control} onChange={(ev) => setFrame(ev.target.value)}>
            {intraday.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          <input type="date" className={control} value={from} onChange={(ev) => start(ev.target.value)} />
          <input type="date" className={control} value={through} onChange={(ev) => end(ev.target.value)} />
          {(e.provider !== "twelve" ? ["validate"] : ["download", "update", "repair", "validate"]).map((action) => (
            <button
              key={action}
              type="button"
              className={control}
              disabled={busy}
              onClick={() =>
                void send("POST", { action, provider: e.provider, symbol: e.symbol, from, through, frame })
              }
            >
              {action}
            </button>
          ))}
        </div>
        <details>
          <summary>Background jobs · {info.jobs.length}</summary>
          {info.jobs.map((j) => (
            <div key={j.id}>
              {j.symbol} {j.timeframe} · {j.purpose} · {j.status} · attempt {j.attempt} {j.error}{" "}
              {j.status !== "completed" && (
                <button
                  type="button"
                  className={control}
                  onClick={() =>
                    void send("POST", {
                      id: j.id,
                      action: ["queued", "running"].includes(j.status) ? "cancel" : "retry",
                    })
                  }
                >
                  {["queued", "running"].includes(j.status) ? "Cancel" : "Retry"}
                </button>
              )}
            </div>
          ))}
        </details>
      </div>
    </Panel>
  );
}
