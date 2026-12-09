import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeBase58, HDNodeWallet, keccak256, SigningKey } from "ethers";
import { createHash } from "node:crypto";
import { deriveTronDepositAddress } from "./tron-wallet";
import { findConfirmedTronPayment } from "./tron-verification";

const usdt = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const contractHex = "a614f803b6fd780986a42c78ec9c7f77e6ded13c";
const txid = "a".repeat(64);
const recipient = "b".repeat(40);
const timestamp = Date.now() - 120_000;
const invoice = {
  address: "TDpBe64DqirkKWj6HWuR1pWgmnhw2wDacE",
  hexAddress: `41${recipient}`,
  amount: "15.25",
  createdAt: new Date(timestamp - 3000),
  expiresAt: new Date(timestamp + 3000),
};
const transfer = {
  transaction_id: txid,
  to: invoice.address,
  type: "Transfer",
  token_info: { address: usdt, decimals: 6 },
  value: "15250000",
};
const log = {
  address: contractHex,
  topics: [
    "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
    "a".repeat(64),
    recipient.padStart(64, "0"),
  ],
  data: (15_250_000).toString(16).padStart(64, "0"),
};
const receipt = { id: txid, blockTimeStamp: timestamp, receipt: { result: "SUCCESS" }, log: [log] };

test("derives distinct TRON addresses from a public-only branch and matches offline child keys", () => {
  const branch = HDNodeWallet.fromSeed(Buffer.alloc(32, 42)).derivePath("m/44'/195'/0'/0");
  const publicBranch = branch.neuter();
  const first = deriveTronDepositAddress(publicBranch, 1);
  assert.notEqual(first.base58, deriveTronDepositAddress(publicBranch, 2).base58);
  assert.match(first.base58, /^T[1-9A-HJ-NP-Za-km-z]{33}$/);

  const publicKey = SigningKey.computePublicKey(branch.deriveChild(1).privateKey, false);
  assert.equal(first.hex, `41${keccak256(`0x${publicKey.slice(4)}`).slice(-40)}`);
  const decoded = decodeBase58(first.base58).toString(16);
  assert.equal(decoded.slice(0, 42), first.hex);
  const payload = Buffer.from(decoded.slice(0, 42), "hex");
  const hash = createHash("sha256").update(payload).digest();
  assert.equal(decoded.slice(42), createHash("sha256").update(hash).digest("hex").slice(0, 8));
});

test("requires a final matching USDT transfer, retries missing receipts, and paginates history", async (t) => {
  let records: unknown[] = [transfer];
  let chainReceipt: unknown = receipt;
  let fingerprint = false;

  const fetch = t.mock.method(globalThis, "fetch", async (request: string, options?: RequestInit) => {
    const url = new URL(request);
    if (url.pathname.includes("transactions/trc20")) {
      assert.equal(url.searchParams.get("only_confirmed"), "true");
      assert.equal(url.searchParams.get("only_to"), "true");
      assert.equal(url.searchParams.get("contract_address"), usdt);
      if (fingerprint && !url.searchParams.has("fingerprint")) {
        return Response.json({ success: true, data: [], meta: { fingerprint: "next" } });
      }
      return Response.json({ success: true, data: records });
    }
    assert.equal(url.pathname, "/walletsolidity/gettransactioninfobyid");
    assert.deepEqual(JSON.parse(String(options?.body)), { value: txid });
    return Response.json(chainReceipt);
  });

  assert.equal(await findConfirmedTronPayment(invoice), txid);
  fingerprint = true;
  assert.equal(await findConfirmedTronPayment(invoice), txid);
  fingerprint = false;
  records = [
    { ...transfer, to: "another invoice" },
    { ...transfer, value: "15000000" },
    { ...transfer, token_info: { address: "counterfeit", decimals: 6 } },
  ];
  fetch.mock.resetCalls();
  assert.equal(await findConfirmedTronPayment(invoice), null);
  assert.equal(fetch.mock.callCount(), 1);
  records = [transfer];
  for (const invalidReceipt of [
    { ...receipt, blockTimeStamp: invoice.expiresAt.getTime() + 1 },
    { ...receipt, blockTimeStamp: invoice.createdAt.getTime() - 1 },
    { ...receipt, receipt: { result: "REVERT" } },
    { ...receipt, log: [{ ...log, address: "c".repeat(40) }] },
    { ...receipt, log: [{ ...log, data: "0".repeat(64) }] },
  ]) {
    chainReceipt = invalidReceipt;
    assert.equal(await findConfirmedTronPayment(invoice), null);
  }
  chainReceipt = {};
  await assert.rejects(() => findConfirmedTronPayment(invoice), /receipt is unavailable/);
});
