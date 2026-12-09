import assert from "node:assert/strict";
import { test } from "node:test";
import { canLinkMt5Account } from "./account-link";

const empty = { platform: "MT5", mt5AccountNumber: null, ctraderAccountId: null, tradeLockerAccountId: null, directConnection: null, _count: { trades: 0 } };
test("a new MT5 login can only claim an empty placeholder", () => {
  assert.equal(canLinkMt5Account(empty, false), true);
  assert.equal(canLinkMt5Account({ ...empty, mt5AccountNumber: "old-login" }, false), false);
  assert.equal(canLinkMt5Account({ ...empty, _count: { trades: 12 } }, false), false);
  assert.equal(canLinkMt5Account({ ...empty, platform: "MT4" }, false), false);
  assert.equal(canLinkMt5Account({ ...empty, ctraderAccountId: "123" }, false), false);
  assert.equal(canLinkMt5Account({ ...empty, tradeLockerAccountId: "123" }, false), false);
});
test("reconnecting the exact existing connection preserves its journal account", () => {
  assert.equal(canLinkMt5Account({ ...empty, mt5AccountNumber: "123", _count: { trades: 99 } }, true), true);
});
