// No network and no identity, usage, generation order, cost or latency in reviewer packets.
import { open, records } from "./budget.mjs";
import { scenarios } from "./cases.mjs";
import { pathToFileURL } from "node:url";
export function ordered(db) {
  const list = records(db);
  return scenarios.flatMap((s) => {
    const group = list
      .filter((r) => r.s.id === s.id && r.result != null)
      .sort((a, b) => a.blind.localeCompare(b.blind, "en"));
    if (group.length !== 3) return [];
    return group.map((x, i) => ({ ...x, label: s.id + "abc"[i] }));
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const db = open();
  for (const r of ordered(db)) {
    if (r.s.id < Number(process.argv[2]) || r.s.id > Number(process.argv[3]))
      continue;
    if (r.label.endsWith("a"))
      console.log("\n", r.s.id, r.s.expected ?? "NA", r.s.anchor);
    console.log(
      r.label,
      (r.ok ? r.text : "[incomplete]")
        .replace(/gpt[-\w.]+|luna|sol\b|astra/gi, "…")
        .replace(/\n+/g, " / "),
    );
  }
  db.close();
}
