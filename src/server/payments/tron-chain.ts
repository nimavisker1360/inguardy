import { createHash } from "node:crypto";
import { decodeBase58 } from "ethers";

export const mainnetTron = {
  origin: "https://api.trongrid.io",
  token: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
} as const;

export const transferTopic = "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
export const txidPattern = /^[a-f0-9]{64}$/i;

export type TronNetwork = { origin: string; token: string };
export type TronReceipt = {
  id?: string;
  blockTimeStamp?: number;
  fee?: number;
  result?: string;
  receipt?: { result?: string };
  log?: { address: string; topics: string[]; data: string }[];
};

export function tronHex(address: string) {
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) throw new Error("Invalid TRON address");
  const bytes = Buffer.from(decodeBase58(address).toString(16), "hex");
  const payload = bytes.subarray(0, 21);
  const hash = (input: Buffer) => createHash("sha256").update(input).digest();
  if (bytes.length !== 25 || payload[0] !== 0x41 || !hash(hash(payload)).subarray(0, 4).equals(bytes.subarray(21))) {
    throw new Error("Invalid TRON address checksum");
  }
  return payload.toString("hex");
}

export const addressWord = (address: string) => tronHex(address).slice(2).padStart(64, "0");
export const amountWord = (amount: bigint) => amount.toString(16).padStart(64, "0");

export function formatTronUnits(units: bigint | null) {
  if (units === null) return null;
  const fraction = (units % BigInt(1_000_000)).toString().padStart(6, "0").replace(/0+$/, "");
  return `${units / BigInt(1_000_000)}${fraction ? `.${fraction}` : ""}`;
}

export async function readTron<T>(path: string, body?: object, network: TronNetwork = mainnetTron): Promise<T> {
  const headers = new Headers();
  const key = process.env.TRONGRID_API_KEY?.trim();
  if (key && new URL(network.origin).hostname.endsWith(".trongrid.io")) headers.set("TRON-PRO-API-KEY", key);
  if (body) headers.set("Content-Type", "application/json");
  const response = await fetch(`${network.origin}${path}`, {
    method: body ? "POST" : "GET",
    headers, body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000), cache: "no-store",
  });
  if (!response.ok) throw new Error(`TronGrid returned HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

export async function confirmedTronBalance(address: string, network: TronNetwork = mainnetTron) {
  const result = await readTron<{ result?: { result?: boolean }; constant_result?: string[] }>("/walletsolidity/triggerconstantcontract", {
    owner_address: tronHex(address), contract_address: tronHex(network.token),
    function_selector: "balanceOf(address)", parameter: addressWord(address),
  }, network);
  const value = result.constant_result?.[0];
  if (!result.result?.result || !value || !txidPattern.test(value)) throw new Error("TRON token balance is unavailable");
  return BigInt(`0x${value}`);
}

export function usdtTransfers(receipt: TronReceipt, token: string) {
  const contract = tronHex(token).slice(2);
  return (receipt.log ?? []).flatMap(log => {
    if (log.address.toLowerCase() !== contract || log.topics.length !== 3 || log.topics[0].toLowerCase() !== transferTopic ||
        ![log.topics[1], log.topics[2], log.data].every(value => txidPattern.test(value))) return [];
    return [{ from: log.topics[1].toLowerCase(), to: log.topics[2].toLowerCase(), amount: BigInt(`0x${log.data}`) }];
  });
}
