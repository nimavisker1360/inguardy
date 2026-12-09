# Automatic TRC20 subscription payments

With `USDT_TRC20_XPUB` configured, a new TRC20 payment request displays an invoice-specific TRON address and the exact USDT amount for 24 hours. The payment monitor checks for a successful, solidified transfer from the official USDT contract to that address. A matching transfer activates the plan or extends existing paid access once, even if the buyer has closed checkout. Transfers included by the deadline are checked for two more hours to allow for indexing. Late payments and amount mismatches need support review.

## Configure a receiving wallet

1. Use a dedicated TRON wallet controlled by the site owner. Export the extended public key from `m/44'/195'/0'/0`. Verify offline that the wallet can recover a child such as `m/44'/195'/0'/0/1` and that its address matches the public derivation. Keep signing keys and the recovery phrase offline.
2. Apply `20261128090000_add_automatic_trc20_payments` and start `inguardy-trc20-payments.service`. Confirm the service is active before setting `USDT_TRC20_XPUB` and a dedicated `TRONGRID_API_KEY` in the production app environment. The first live test received HTTP 429 without a TronGrid API key when checking two invoices. Restart the app and the monitor after updating the environment.
3. Verify checkout shows a unique TRC20 address and the correct amount. Public receipt verification uses [TronGrid](https://developers.tron.network/docs/exchangewallet-integrate-with-the-tron-network). Check the service journal for provider errors and review expired or mismatched transfers by invoice address.

The wallet owner uses the offline wallet to access and consolidate the deposits. Export the payment-to-address index for reconciliation with the wallet. Preserve the database sequence when backing up or restoring the database to avoid reissuing previous addresses. Clearing `USDT_TRC20_XPUB` and restarting the app restores manual checkout for new TRC20 requests. The monitor can continue reconciling previously issued addresses. Existing manual requests and the ERC20 and BEP20 options use the original confirmation flow.

## Production release on 2026-11-28

The application build `.next-trc20-payments-20261128-r2` and payment monitor are active. Release artifacts and source backups are under `/opt/tradivix/trc20-release-20261128/`. The preceding application build remains available through the previous systemd override. The migration is additive.

The final preview used an isolated database and simulated USDT deposits to verify unique addresses, invoice reuse, background activation and renewal, amount mismatch, expiry and the manual checkout fallback. The public domain served login and the plan catalog after release, protected the payment endpoints, and used the migrated database.

Automatic TRC20 checkout is active with the site's public wallet and TronGrid API credentials. Authenticated production checkout issued two distinct addresses at the current 15 USDT monthly price, restored the correct invoice on reload, and isolated both invoices by account. The live monitor checked both addresses, and the production verifier read and validated a confirmed public USDT transfer. Subscription activation and renewal were exercised with simulated deposits in preview.

The checkout follow-up `.next-trc20-checkout-20261128` presents a dedicated payment view after issuing an address. The mobile browser preview verified copying the address, restoring the same invoice on reload, and returning to an existing invoice after opening the plan and network options. Authenticated production checkout served the updated bundle after release. Only the payment form source was released; the deployment backup is under `/opt/tradivix/trc20-checkout-release-20261128/`.
