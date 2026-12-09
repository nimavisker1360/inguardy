import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Mt5BridgeError, runMt5Bridge } from "./python-bridge";

const originalFetch = globalThis.fetch;
const originalUrl = process.env.MT5_BRIDGE_URL;
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalUrl === undefined) delete process.env.MT5_BRIDGE_URL;
  else process.env.MT5_BRIDGE_URL = originalUrl;
});

async function expectCode(code: string) {
  process.env.MT5_BRIDGE_URL = "http://bridge.invalid";
  await assert.rejects(
    runMt5Bridge({ operation: "snapshot", login: "123", password: "test", server: "Broker" }),
    (error: unknown) => error instanceof Mt5BridgeError && error.code === code
  );
}

test("an unreachable bridge returns a service error instead of a save error", async () => {
  globalThis.fetch = async () => { throw new TypeError("fetch failed"); };
  await expectCode("MT5_BRIDGE_UNAVAILABLE");
});

test("a bridge timeout is distinct from rejected credentials", async () => {
  globalThis.fetch = async () => { throw new DOMException("expired", "TimeoutError"); };
  await expectCode("MT5_TIMEOUT");
});

test("an HTML proxy error is normalized", async () => {
  globalThis.fetch = async () => new Response("<html>Bad gateway</html>", { status: 502 });
  await expectCode("MT5_INVALID_RESPONSE");
});

test("empty JSON does not escape as a TypeError", async () => {
  globalThis.fetch = async () => Response.json(null);
  await expectCode("MT5_INVALID_RESPONSE");
});

test("terminal errors preserve their actionable code", async () => {
  globalThis.fetch = async () => Response.json({ ok: false, errorCode: "MT5_TERMINAL_CLOSED", error: "Open MT5" });
  await expectCode("MT5_TERMINAL_CLOSED");
});
