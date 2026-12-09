import {
  addressWord, amountWord, confirmedTronBalance, mainnetTron, readTron, tronHex,
  txidPattern, usdtTransfers, type TronNetwork, type TronReceipt,
} from "./tron-chain";

export async function treasuryTransactionIds(address: string, from: Date, network: TronNetwork) {
  const params = new URLSearchParams({
    only_confirmed: "true", contract_address: network.token, min_timestamp: String(from.getTime()),
    max_timestamp: String(Date.now()), limit: "200",
  });
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    if (cursor) params.set("fingerprint", cursor);
    const page = await readTron<{
      success?: boolean; data?: { type?: string; transaction_id?: string }[]; meta?: { fingerprint?: string };
    }>(`/v1/accounts/${address}/transactions/trc20?${params}`, undefined, network);
    if (!page.success || !Array.isArray(page.data)) throw new Error("TRON transfer history is unavailable");
    for (const record of page.data) {
      if (record.type === "Transfer" && record.transaction_id && txidPattern.test(record.transaction_id)) {
        ids.add(record.transaction_id.toLowerCase());
      }
    }
    cursor = page.meta?.fingerprint;
    if (cursor && cursors.has(cursor)) throw new Error("Repeated TRON transfer cursor");
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return ids;
}

const confirmedReceipts = new Map<string, TronReceipt>();
const transactionOwners = new Map<string, string>();

async function getConfirmedReceipt(id: string, network: TronNetwork) {
  const key = `${network.origin}/${id}`;
  const cached = confirmedReceipts.get(key);
  if (cached) return cached;
  const receipt = await readTron<TronReceipt>("/walletsolidity/gettransactioninfobyid", { value: id }, network);
  if (receipt.id?.toLowerCase() !== id || !Number.isSafeInteger(receipt.blockTimeStamp)) {
    throw new Error("A confirmed TRON receipt is unavailable");
  }
  if (confirmedReceipts.size >= 2048) {
    const oldest = confirmedReceipts.keys().next().value;
    if (oldest) confirmedReceipts.delete(oldest);
  }
  confirmedReceipts.set(key, receipt);
  return receipt;
}

async function getTransactionOwner(id: string, network: TronNetwork) {
  const key = `${network.origin}/${id}`;
  const cached = transactionOwners.get(key);
  if (cached) return cached;
  const tx = await readTron<{ raw_data?: { contract?: { parameter?: { value?: { owner_address?: string } } }[] } }>(
    "/walletsolidity/gettransactionbyid", { value: id }, network,
  );
  const owner = tx.raw_data?.contract?.[0]?.parameter?.value?.owner_address;
  if (!owner) throw new Error("The sweep fee payer is unavailable");
  const address = owner.startsWith("T") ? tronHex(owner) : owner.toLowerCase();
  if (!/^41[a-f0-9]{40}$/.test(address)) throw new Error("The sweep fee payer is invalid");
  if (transactionOwners.size >= 2048) {
    const oldest = transactionOwners.keys().next().value;
    if (oldest) transactionOwners.delete(oldest);
  }
  transactionOwners.set(key, address);
  return address;
}

export async function readTreasurySnapshot(
  address: string,
  destination: string | null,
  issuedAt: Date,
  network: TronNetwork = mainnetTron,
  transactionIds = treasuryTransactionIds,
) {
  const source = addressWord(address);
  const target = destination ? addressWord(destination) : null;
  const ids = await transactionIds(address, issuedAt, network);
  let receivedUnits = BigInt(0);
  let outgoingUnits = BigInt(0);
  let sweptUnits = BigInt(0);
  let paidFeeSun = BigInt(0);
  let latestSweepTxid: string | null = null;
  let latestSweepTime = 0;

  for (const id of ids) {
    const receipt = await getConfirmedReceipt(id, network);
    const time = receipt.blockTimeStamp ?? 0;
    if (time < issuedAt.getTime() || receipt.receipt?.result !== "SUCCESS" || receipt.result === "FAILED") continue;
    let sweptInTransaction = false;
    for (const transfer of usdtTransfers(receipt, network.token)) {
      if (transfer.to === source && transfer.from !== source) receivedUnits += transfer.amount;
      if (transfer.from !== source || transfer.to === source) continue;
      outgoingUnits += transfer.amount;
      if (transfer.to === target && transfer.amount > BigInt(0)) {
        sweptUnits += transfer.amount;
        sweptInTransaction = true;
      }
    }
    if (sweptInTransaction) {
      const fee = receipt.fee ?? 0;
      if (!Number.isSafeInteger(fee) || fee < 0) throw new Error("A sweep receipt has an invalid fee");
      if (fee > 0 && await getTransactionOwner(id, network) === `41${source.slice(24)}`) paidFeeSun += BigInt(fee);
      if (time >= latestSweepTime) {
        latestSweepTxid = id;
        latestSweepTime = time;
      }
    }
  }

  const balanceUnits = await confirmedTronBalance(address, network);
  return { balanceUnits, receivedUnits, outgoingUnits, sweptUnits, paidFeeSun, latestSweepTxid };
}

let cachedPrices: { origin: string; checked: number; energy: bigint; bandwidth: bigint } | undefined;

export async function quoteTronSweep(source: string, destination: string, amount: bigint, network: TronNetwork = mainnetTron) {
  const transfer = {
    owner_address: tronHex(source), contract_address: tronHex(network.token),
    function_selector: "transfer(address,uint256)", parameter: addressWord(destination) + amountWord(amount),
  };
  const call = await readTron<{
    result?: { result?: boolean }; energy_used?: number; constant_result?: string[]; logs?: TronReceipt["log"];
  }>("/wallet/triggerconstantcontract", transfer, network);
  const energyUsed = call.energy_used ?? 0;
  const matchingTransfer = usdtTransfers({ log: call.logs }, network.token).some(event =>
    event.from === addressWord(source) && event.to === addressWord(destination) && event.amount === amount,
  );
  const returnedFalse = call.constant_result?.[0] === "0".repeat(64);
  if (!call.result?.result || !Number.isSafeInteger(energyUsed) || energyUsed <= 0 ||
      !matchingTransfer && (returnedFalse || (call.logs?.length ?? 0) > 0)) {
    throw new Error("TRON sweep simulation failed");
  }
  const estimate = await readTron<{ result?: { result?: boolean }; energy_required?: number }>(
    "/wallet/estimateenergy", transfer, network,
  ).catch(() => null);
  const estimatedEnergy = estimate?.result?.result ? estimate.energy_required ?? 0 : 0;
  const energyRequired = BigInt(Number.isSafeInteger(estimatedEnergy) ? Math.max(energyUsed, estimatedEnergy) : energyUsed);
  if (cachedPrices?.origin !== network.origin || Date.now() - cachedPrices.checked > 120_000) {
    const result = await readTron<{ chainParameter?: { key: string; value?: number }[] }>("/wallet/getchainparameters", {}, network);
    const energyPrice = result.chainParameter?.find(parameter => parameter.key === "getEnergyFee")?.value;
    const bandwidthPrice = result.chainParameter?.find(parameter => parameter.key === "getTransactionFee")?.value;
    if (typeof energyPrice !== "number" || typeof bandwidthPrice !== "number" ||
        !Number.isSafeInteger(energyPrice) || !Number.isSafeInteger(bandwidthPrice) || energyPrice < 1 || bandwidthPrice < 1) {
      throw new Error("TRON resource prices are unavailable");
    }
    cachedPrices = { origin: network.origin, checked: Date.now(), energy: BigInt(energyPrice), bandwidth: BigInt(bandwidthPrice) };
  }
  const energyFeeSun = energyRequired * cachedPrices.energy;
  return { energyRequired, energyPriceSun: cachedPrices.energy, energyFeeSun, estimatedFeeSun: energyFeeSun + BigInt(700) * cachedPrices.bandwidth };
}
