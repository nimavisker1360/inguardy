import assert from "node:assert/strict";
import { test } from "node:test";
import { addressWord, amountWord, transferTopic, tronHex } from "./tron-chain";
import { quoteTronSweep } from "./tron-treasury";

test("Nile USDT can return zero with a matching simulated transfer", async (t) => {
  const source = "TDCVsTf6PSVh3k363sGdCt6wUnxBUPFvkM";
  const destination = "TA9pNQaftfxGj6tJpZysikQ94tDJ398xNk";
  const amount = BigInt(1_000_000);
  const network = { origin: "https://nile.trongrid.io", token: "TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf" };
  const transfer = { address: tronHex(network.token).slice(2), topics: [transferTopic, addressWord(source), addressWord(destination)], data: amountWord(amount) };
  let logs = [transfer];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const path = new URL(url).pathname;
    if (path.endsWith("triggerconstantcontract")) {
      return Response.json({ result: { result: true }, energy_used: 14650, constant_result: ["0".repeat(64)], logs });
    }
    if (path.endsWith("estimateenergy")) return Response.json({ result: { result: true }, energy_required: 21975 });
    return Response.json({ chainParameter: [{ key: "getEnergyFee", value: 100 }, { key: "getTransactionFee", value: 1000 }] });
  });

  const quote = await quoteTronSweep(source, destination, amount, network);
  assert.equal(quote.energyRequired, BigInt(21975));
  assert.equal(quote.estimatedFeeSun, BigInt(2_897_500));
  logs = [];
  await assert.rejects(() => quoteTronSweep(source, destination, amount, network), /simulation failed/);
  logs = [{ ...transfer, data: amountWord(BigInt(1)) }];
  await assert.rejects(() => quoteTronSweep(source, destination, amount, network), /simulation failed/);
});
