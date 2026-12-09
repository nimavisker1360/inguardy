# Inguardy TRON treasury

Open **Admin → Payments → TRON treasury**. The report shows confirmed subscription revenue, USDT received by invoice addresses, balances, transfers into the main wallet, and confirmed sweep fees in TRX. Each address shows its last successful check and the latest confirmed sweep. Estimates assume the current network prices before available Energy and bandwidth credits. Actual fees come from the solidified transaction receipt.

The original checkout issued invoice addresses and verified deposits. The treasury keeps those addresses independently of user accounts and invoices so it can monitor remaining funds after an invoice or account is deleted. The main destination is index `0` of the same TRON wallet branch. The report accounts for TRON invoice addresses. Confirmed subscription revenue is the gross amount recorded by checkout across supported networks.

## Collect funds

1. Download the sweep plan on the treasury page. It includes funded, recently checked addresses that match the configured wallet. The file contains public addresses, derivation indices, and amounts in micro-USDT.
2. Install the project dependencies on the owner-operated device. Use a Node.js version supported by the pinned TronWeb package. On the online device, set `TRONGRID_API_KEY` in the session environment and prepare the plan with a per-address fee ceiling in TRX.

   ```powershell
   node --import tsx scripts/tron-sweep.ts prepare plan.json unsigned.json <max-fee-TRX>
   ```

   The tool rechecks each balance and simulates each transfer. The source needs an active TRON account and enough TRX or delegated Energy for the transfer. Resource prices and actual fees can change. `fee_limit` caps the Energy fee and bandwidth is charged separately. If a source needs activation or funding, arrange that from the owner wallet and refresh the plan before retrying.

3. Transfer `unsigned.json` to the disconnected signing device. Confirm the main wallet address from your wallet and supply it as a separate argument. Review the displayed amounts and per-address Energy caps before entering your wallet recovery phrase at the hidden local prompt.

   ```powershell
   node --import tsx scripts/tron-sweep.ts sign unsigned.json signed.json <main-wallet-address> --mainnet
   ```

   The signer derives `m/44'/195'/0'/0/<index>` in memory and checks the destination against index `0`. Keep recovery material on the disconnected device. The site, database, server logs, and generated files contain only public addresses, transaction data, or signatures.

4. Move `signed.json` to the online device. Verify the destination again and explicitly broadcast the signed transactions before their expiration, typically about 15 minutes after preparation.

   ```powershell
   node --import tsx scripts/tron-sweep.ts broadcast signed.json <main-wallet-address> --mainnet
   ```

   The broadcaster validates each signature and prints the accepted transaction IDs. Check the IDs before replacing any transaction after an interruption. The same signed transaction can be retried by ID until it expires. The panel updates the balance, transferred amount, paid fee, and sweep status after final confirmation and the next check.

The online operator and signing device may be separate machines. Install the pinned dependencies on the signer before disconnecting it. There is no admin endpoint for uploading a seed, a private key, or a signed transaction. The treasury worker only reads confirmed on-chain data.

## Validation

An isolated TRON Runtime Environment received 15 and 30 units of a six-decimal test token at two separate child addresses. The operator tool prepared, signed, and broadcast both transfers to index `0`. Both child balances reached zero, the main wallet received 45 test units, and the report read the actual fees from confirmed receipts. The signer also rejected a mismatched destination and modified transaction, and preparation rejected a fee budget below the estimate.

The confirmed sweeps paid 4.226 test TRX in total. In a separate checkout preview, the admin browser displayed the totals, estimated and paid fees, sweep statuses, and the authenticated plan download. The preview API verified that newly issued addresses are recorded independently of user deletions.

## Production release on 2026-11-28

Build `.next-tron-treasury-20261128` and `inguardy-tron-treasury.service` are active. The authenticated report synchronized both registered production invoice addresses and read the main wallet balance. The migration is additive. Release artifacts and source backups are under `/opt/tradivix/tron-treasury-release-20261128/`. The prior application build remains available through its systemd override. Signing and broadcasting use the operator tool on the owner's devices.

## Nile public testnet acceptance

The separate Nile checkout started with 1,000 test TRX and 1,000 test USDT. It issued a 1 USDT invoice, confirmed the [Nile deposit](https://nile.tronscan.org/#/transaction/975b8995590b4fd1068455c127c8a7293be0a75b115fcb10df4bd297e344b7c3), and activated exactly one 30-day subscription in the isolated database. The [Nile sweep](https://nile.tronscan.org/#/transaction/a5b77132cdf0a1dcc196d23cd67817a182664f623cc0cc2c1882e08ddc814ed3) returned the 1 test USDT to the test main wallet. The invoice balance reached zero and the confirmed receipt reported 14,650 Energy, 345 Bandwidth, and zero test TRX paid.

The Nile USDT simulation returned zero while emitting the correct transfer event. The quote now accepts that case only when the token, source, destination, and amount match. It uses the higher resource estimate when the node supplies one. The targeted treasury worker release and its backup are under `/opt/tradivix/tron-treasury-release-20261128/nile-quote-fix/`.
