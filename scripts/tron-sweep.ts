import { readFileSync, writeFileSync } from "node:fs";
import { HDNodeWallet, parseUnits } from "ethers";
import { TronWeb, Types } from "tronweb";
import { z } from "zod";
import { addressWord, amountWord, confirmedTronBalance, formatTronUnits, mainnetTron, tronHex, txidPattern, type TronNetwork } from "../src/server/payments/tron-chain";
import { quoteTronSweep } from "../src/server/payments/tron-treasury";
import { deriveTronDepositAddress } from "../src/server/payments/tron-wallet";

const planSchema = z.object({
  version: z.literal(1),
  network: z.enum(["mainnet", "nile", "private"]),
  token: z.string(),
  destination: z.string(),
  sources: z.array(z.object({ index: z.number().int().positive().max(2_147_483_647), address: z.string(), amountUnits: z.string().regex(/^[1-9][0-9]{0,30}$/) })).nonempty(),
});
export type SweepPlan = z.infer<typeof planSchema>;
type TransferTransaction = Types.Transaction<Types.TriggerSmartContract>;
type SignedTransferTransaction = Types.SignedTransaction<Types.TriggerSmartContract>;
type SweepBundle = { plan: SweepPlan; maxFeeSun: string; transactions: TransferTransaction[] };

function resolveNetwork(plan: SweepPlan): TronNetwork {
  if (plan.network === "mainnet") {
    if (plan.token !== mainnetTron.token) throw new Error("Expected the official mainnet USDT contract");
    return mainnetTron;
  }
  if (plan.network === "nile") {
    if (plan.token !== "TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf") throw new Error("Expected the Nile test USDT contract");
    return { origin: "https://nile.trongrid.io", token: plan.token };
  }
  const origin = process.env.TRON_SWEEP_PRIVATE_RPC;
  if (origin && /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin)) return { origin, token: plan.token };
  throw new Error("A private test network must use a local 127.0.0.1 RPC");
}

function createClient(network: TronNetwork) {
  const key = process.env.TRONGRID_API_KEY?.trim();
  const headers = key && new URL(network.origin).hostname.endsWith(".trongrid.io") ? { "TRON-PRO-API-KEY": key } : {};
  return new TronWeb({ fullHost: network.origin, headers });
}

function validatePlan(input: unknown) {
  const plan = planSchema.parse(input);
  tronHex(plan.token);
  tronHex(plan.destination);
  const indices = new Set<number>();
  const addresses = new Set<string>();
  for (const source of plan.sources) {
    tronHex(source.address);
    if (source.address === plan.destination || indices.has(source.index) || addresses.has(source.address)) {
      throw new Error("Duplicate or invalid source in the sweep plan");
    }
    indices.add(source.index);
    addresses.add(source.address);
  }
  if (plan.network !== "private") resolveNetwork(plan);
  return plan;
}

function validateTransactions(bundle: SweepBundle) {
  const plan = validatePlan(bundle.plan);
  const max = BigInt(bundle.maxFeeSun);
  if (max < BigInt(1) || max > BigInt(1_000_000_000)) throw new Error("Invalid sweep fee limit");
  if (!Array.isArray(bundle.transactions) || bundle.transactions.length !== plan.sources.length) throw new Error("Incomplete sweep bundle");
  for (const [index, tx] of bundle.transactions.entries()) {
    const source = plan.sources[index];
    const { contract, expiration, fee_limit: feeLimit } = tx.raw_data;
    const trigger = contract?.[0];
    const value = trigger?.parameter?.value;
    if (!txidPattern.test(tx.txID) || !Number.isSafeInteger(expiration) || expiration <= Date.now() ||
        !Number.isSafeInteger(feeLimit) || feeLimit! <= 0 || BigInt(feeLimit!) > max ||
        trigger?.type !== Types.ContractType.TriggerSmartContract || contract.length !== 1 || tx.raw_data.data ||
        trigger.parameter.type_url !== "type.googleapis.com/protocol.TriggerSmartContract" ||
        (trigger.Permission_id ?? 0) !== 0 || (value.call_value ?? 0) !== 0 ||
        (value.call_token_value ?? 0) !== 0 || (value.token_id ?? 0) !== 0 ||
        value.owner_address.toLowerCase() !== tronHex(source.address) ||
        value.contract_address.toLowerCase() !== tronHex(plan.token) ||
        value.data?.toLowerCase() !== `a9059cbb${addressWord(plan.destination)}${amountWord(BigInt(source.amountUnits))}`) {
      throw new Error("Unsigned transaction does not match the sweep plan or has expired");
    }
  }
  return plan;
}

export async function prepareSweeps(input: SweepPlan, maxFeeSun: bigint) {
  const plan = validatePlan(input);
  if (maxFeeSun < BigInt(1) || maxFeeSun > BigInt(1_000_000_000)) throw new Error("Fee ceiling must be between 0.000001 and 1000 TRX per address");
  const network = resolveNetwork(plan);
  const rpc = createClient(network);
  const transactions: TransferTransaction[] = [];
  for (const source of plan.sources) {
    const amount = BigInt(source.amountUnits);
    const current = await confirmedTronBalance(source.address, network);
    if (current !== amount) throw new Error(`Balance changed for index ${source.index}. Refresh the sweep plan.`);
    const quote = await quoteTronSweep(source.address, plan.destination, amount, network);
    const feeLimit = (quote.energyFeeSun * BigInt(125) + BigInt(99)) / BigInt(100);
    const maxWithBandwidth = feeLimit + quote.estimatedFeeSun - quote.energyFeeSun;
    if (maxWithBandwidth > maxFeeSun) throw new Error(`Estimated fee for index ${source.index} exceeds the fee ceiling`);
    const account = await rpc.trx.getAccount(source.address);
    const resources = await rpc.trx.getAccountResources(source.address);
    const freeEnergy = BigInt(Math.max(0, (resources.EnergyLimit ?? 0) - (resources.EnergyUsed ?? 0)));
    const energyRequired = quote.energyRequired;
    const uncoveredEnergy = energyRequired > freeEnergy ? energyRequired - freeEnergy : BigInt(0);
    const burnEstimate = uncoveredEnergy * quote.energyPriceSun + quote.estimatedFeeSun - quote.energyFeeSun;
    if (!account.address || BigInt(account.balance ?? 0) < burnEstimate) {
      throw new Error(`Index ${source.index} needs TRX or delegated Energy before a sweep`);
    }
    const reply = await rpc.transactionBuilder.triggerSmartContract(plan.token, "transfer(address,uint256)", {
      feeLimit: Number(feeLimit),
    }, [{ type: "address", value: plan.destination }, { type: "uint256", value: source.amountUnits }], source.address);
    if (!reply.result.result || !reply.transaction) throw new Error(`Could not prepare a sweep for index ${source.index}`);
    transactions.push(await rpc.transactionBuilder.extendExpiration(reply.transaction, 900, { txLocal: true }));
  }
  const bundle = { plan, maxFeeSun: maxFeeSun.toString(), transactions };
  validateTransactions(bundle);
  return bundle;
}

export async function signSweeps(bundle: SweepBundle, branch: HDNodeWallet, verifiedDestination: string) {
  const plan = validateTransactions(bundle);
  if (plan.destination !== verifiedDestination || deriveTronDepositAddress(branch.neuter(), 0).base58 !== verifiedDestination) {
    throw new Error("The sweep destination differs from the independently verified main wallet");
  }
  const offline = new TronWeb({ fullHost: "http://127.0.0.1:1" });
  const transactions: SignedTransferTransaction[] = [];
  for (const [index, source] of plan.sources.entries()) {
    const child = branch.deriveChild(source.index);
    if (deriveTronDepositAddress(branch.neuter(), source.index).base58 !== source.address) {
      throw new Error(`Sweep source at index ${source.index} is outside this wallet`);
    }
    const signature = (bundle.transactions[index] as Partial<SignedTransferTransaction>).signature;
    if (signature && (!Array.isArray(signature) || signature.length)) throw new Error("Expected an unsigned transaction");
    try {
      transactions.push(await offline.trx.sign(bundle.transactions[index], child.privateKey.slice(2)));
    } catch {
      throw new Error(`Transaction validation or signing failed for index ${source.index}`);
    }
  }
  return { ...bundle, transactions };
}

export async function broadcastSweeps(bundle: SweepBundle, onAccepted: (txid: string) => void) {
  const plan = validateTransactions(bundle);
  const rpc = createClient(resolveNetwork(plan));
  for (const [index, unsigned] of bundle.transactions.entries()) {
    const tx = unsigned as SignedTransferTransaction;
    if (!Array.isArray(tx.signature) || tx.signature.length !== 1 || !/^[a-f0-9]{130}$/i.test(tx.signature[0])) {
      throw new Error("Every sweep transaction must have one valid signature");
    }
    const recovered = rpc.trx.ecRecover(tx);
    if (recovered !== plan.sources[index].address) throw new Error("Sweep signature does not belong to the invoice address");
  }
  for (const unsigned of bundle.transactions) {
    const tx = unsigned as SignedTransferTransaction;
    const result = await rpc.trx.sendRawTransaction(tx);
    if (!result.result && (result as { code?: string }).code !== "DUP_TRANSACTION_ERROR") {
      throw new Error(`TRON rejected ${tx.txID}. Check its status before preparing a replacement.`);
    }
    onAccepted(tx.txID);
  }
}

function hiddenPhrase(): Promise<string> {
  const input = process.stdin;
  if (!input.isTTY || !input.setRawMode) throw new Error("Run the signer from a local terminal with a hidden input prompt");
  process.stderr.write("Wallet recovery phrase (hidden): ");
  return new Promise((resolve, reject) => {
    let phrase = "";
    input.setRawMode(true);
    input.setEncoding("utf8");
    input.resume();
    function finish() {
      input.setRawMode(false);
      input.pause();
      input.off("data", read);
      process.stderr.write("\n");
    }
    function read(chunk: string) {
      for (const char of chunk) {
        if (char === "\u0003") { finish(); reject(new Error("Signing canceled")); return; }
        if (char === "\r" || char === "\n") { finish(); resolve(phrase.trim()); return; }
        if (char === "\u007f" || char === "\b") phrase = phrase.slice(0, -1);
        else if (char >= " " && phrase.length < 1024) phrase += char;
      }
    }
    input.on("data", read);
  });
}

async function runCommand() {
  const [action, input, outputOrDestination, limitOrDestination, ...flags] = process.argv.slice(2);
  if (!input) throw new Error("Use prepare <plan> <unsigned> <max-fee-TRX>, sign <unsigned> <signed> <main-address>, or broadcast <signed> <main-address>");
  const artifact = JSON.parse(readFileSync(input, "utf8"));
  const save = (path: string, data: SweepBundle) => writeFileSync(path, JSON.stringify(data, null, 2), { flag: "wx", mode: 0o600 });

  if (action === "prepare") {
    const bundle = await prepareSweeps(artifact, parseUnits(limitOrDestination, 6));
    save(outputOrDestination, bundle);
    console.info(`Prepared ${bundle.transactions.length} unsigned transfers`);
    return;
  }
  const plan = validateTransactions(artifact);
  const expectedDestination = action === "sign" ? limitOrDestination : outputOrDestination;
  const allowMainnet = flags.includes("--mainnet") || action === "broadcast" && limitOrDestination === "--mainnet";
  if (plan.destination !== expectedDestination || plan.network === "mainnet" && !allowMainnet) {
    throw new Error("Verify the main wallet address and include --mainnet for live transfers");
  }
  if (action === "sign") {
    console.info(`${plan.network}: ${plan.sources.length} transfers to ${plan.destination}`);
    for (const [index, source] of plan.sources.entries()) {
      console.info(`/${source.index}   ${formatTronUnits(BigInt(source.amountUnits))} USDT   Energy cap ${formatTronUnits(BigInt(artifact.transactions[index].raw_data.fee_limit))} TRX`);
    }
    const secret = await hiddenPhrase();
    let branch: HDNodeWallet;
    try { branch = HDNodeWallet.fromPhrase(secret, "", "m/44'/195'/0'/0"); }
    catch { throw new Error("Wallet recovery phrase is invalid"); }
    save(outputOrDestination, await signSweeps(artifact, branch, expectedDestination));
    console.info("Signed transfers saved locally");
  } else if (action === "broadcast") {
    await broadcastSweeps(artifact, txid => console.info(txid));
  } else {
    throw new Error("Unknown sweep command");
  }
}

if (require.main === module) {
  runCommand().catch(error => { console.error(error instanceof Error ? error.message : "Sweep operation failed"); process.exitCode = 1; });
}
