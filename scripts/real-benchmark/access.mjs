import https from "node:https";
import fs from "node:fs";
import { parseEnv } from "node:util";
if (
  process.argv[2] !== "--verify-access" ||
  process.env.CI ||
  process.env.GITHUB_ACTIONS
)
  throw Error("Manual access check only");
const folder = ".runtime/real-bench-20261218/";
fs.mkdirSync(folder, { recursive: true });
const key = parseEnv(fs.readFileSync(".env", "utf8")).OPENAI_API_KEY?.trim();
if (!key) throw Error("local preflight only");
const results = [];
for (const model of ["gpt-6-luna", "gpt-6.2-sol", "gpt-6.3-astra"]) {
  const result = await new Promise((resolve) => {
    const req = https.get(
      "https://api.openai.com/v1/models/" + model,
      {
        agent: false,
        rejectUnauthorized: true,
        headers: { Authorization: "Bearer " + key },
      },
      (res) => {
        let s = "";
        res.on("data", (b) => (s += b));
        res.on("end", () => {
          let data = {};
          try {
            data = JSON.parse(s);
          } catch {
            return resolve({ model, error: "invalid JSON" });
          }
          resolve({
            model,
            http: res.statusCode,
            exact: data.id === model,
            object: data.object === "model",
            at: new Date().toISOString(),
          });
        });
      },
    );
    req.setTimeout(16000, () => req.destroy());
    req.on("error", (e) => resolve({ model, error: e.code }));
  });
  console.log(result);
  results.push(result);
}
fs.writeFileSync(folder + "access.json", JSON.stringify(results));
