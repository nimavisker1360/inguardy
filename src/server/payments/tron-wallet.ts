import { createHash } from "node:crypto";
import { encodeBase58, HDNodeWallet, HDNodeVoidWallet } from "ethers";

export function getTronDepositWallet() {
  const xpub = process.env.USDT_TRC20_XPUB?.trim();
  if (!xpub) return null;
  if (!xpub.startsWith("xpub")) throw new Error("TRON deposit wallet must use an xpub");

  const wallet = HDNodeWallet.fromExtendedKey(xpub);
  if (!(wallet instanceof HDNodeVoidWallet) || wallet.depth !== 4 || wallet.index !== 0) {
    throw new Error("TRON deposit xpub must be from the m/44'/195'/0'/0 branch");
  }
  return wallet;
}

export function deriveTronDepositAddress(wallet: HDNodeVoidWallet, index: number) {
  const hex = `41${wallet.deriveChild(index).address.slice(2)}`.toLowerCase();
  const bytes = Buffer.from(hex, "hex");
  const hash = createHash("sha256").update(bytes).digest();
  const checksum = createHash("sha256").update(hash).digest().subarray(0, 4);
  return { hex, base58: encodeBase58(Buffer.concat([bytes, checksum])) };
}
