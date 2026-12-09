const tronGrid = "https://api.trongrid.io";
const usdtAddress = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const usdtLogAddress = "a614f803b6fd780986a42c78ec9c7f77e6ded13c";
const transferTopic = "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const transactionId = /^[a-f0-9]{64}$/i;

type Invoice = {
  address: string;
  hexAddress: string;
  amount: string;
  createdAt: Date;
  expiresAt: Date;
};

type Transfer = {
  transaction_id?: string;
  type?: string;
  to?: string;
  value?: string;
  token_info?: { address?: string; decimals?: number };
};

type Receipt = {
  id?: string;
  blockTimeStamp?: number;
  receipt?: { result?: string };
  log?: { address?: string; topics?: string[]; data?: string }[];
};

async function tronGridRequest<T>(path: string, txid?: string): Promise<T> {
  const headers = new Headers();
  const apiKey = process.env.TRONGRID_API_KEY?.trim();
  if (apiKey) headers.set("TRON-PRO-API-KEY", apiKey);
  if (txid) headers.set("Content-Type", "application/json");

  const response = await fetch(`${tronGrid}${path}`, {
    method: txid ? "POST" : "GET",
    headers,
    body: txid ? JSON.stringify({ value: txid }) : undefined,
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`TronGrid returned HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

export async function findConfirmedTronPayment(invoice: Invoice): Promise<string | null> {
  const [whole, fraction = ""] = invoice.amount.split(".");
  const expected = BigInt(`${whole}${fraction.padEnd(6, "0")}`);
  const from = invoice.createdAt.getTime();
  const to = invoice.expiresAt.getTime();
  const toTopic = invoice.hexAddress.slice(2).padStart(64, "0");
  const params = new URLSearchParams({
    only_confirmed: "true",
    only_to: "true",
    contract_address: usdtAddress,
    min_timestamp: String(from),
    max_timestamp: String(Math.min(to, Date.now())),
    limit: "200",
  });

  const inspected = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    if (cursor) params.set("fingerprint", cursor);
    const page = await tronGridRequest<{ success?: boolean; data?: Transfer[]; meta?: { fingerprint?: string } }>(
      `/v1/accounts/${invoice.address}/transactions/trc20?${params}`,
    );
    if (!page?.success || !Array.isArray(page.data)) throw new Error("Invalid TronGrid transfer history");

    for (const transfer of page.data) {
      const txid = typeof transfer?.transaction_id === "string" ? transfer.transaction_id.toLowerCase() : "";
      if (!transactionId.test(txid) || inspected.has(txid) || transfer.to !== invoice.address ||
          transfer.type !== "Transfer" || transfer.token_info?.address !== usdtAddress ||
          transfer.token_info.decimals !== 6 || transfer.value !== expected.toString()) continue;

      inspected.add(txid);
      const receipt = await tronGridRequest<Receipt>("/walletsolidity/gettransactioninfobyid", txid);
      const blockTime = receipt?.blockTimeStamp;
      if (!receipt?.id || !receipt.receipt?.result || typeof blockTime !== "number" || !Number.isSafeInteger(blockTime)) {
        throw new Error("Solidified TRON receipt is unavailable");
      }
      if (receipt.id.toLowerCase() !== txid || receipt.receipt.result !== "SUCCESS" ||
          blockTime < from || blockTime > to) continue;

      if (receipt.log?.some((log) =>
        log.address?.toLowerCase() === usdtLogAddress && log.topics?.length === 3 &&
        log.topics[0].toLowerCase() === transferTopic && log.topics[2].toLowerCase() === toTopic &&
        typeof log.data === "string" && transactionId.test(log.data) && BigInt(`0x${log.data}`) === expected
      )) return txid;
    }

    cursor = page.meta?.fingerprint;
    if (cursor && cursors.has(cursor)) throw new Error("Repeated TronGrid transfer cursor");
    if (cursor) cursors.add(cursor);
  } while (cursor);

  return null;
}
