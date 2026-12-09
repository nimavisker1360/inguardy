# Account connection and history audit — 2026-10-01

## Account retention

The account API and dashboard query every account owned by the user, including disconnected accounts. Adding an MT5 direct account pauses the user's previous direct connections to avoid desktop account switching, but retains their account cards, trades, and journal data. cTrader accounts absent from the newly authorized grant are disconnected, not deleted. TradeLocker connections remain independent.

Fixed in this audit:

- Removed EA auto-merging/deletion based solely on account number or display name. Different brokers can reuse numbers; every connection key now owns a separate account, including pending keys.
- Added conditional first binding so concurrent uses of a key cannot overwrite the account number.
- Rejected attempts to attach a new MT5 identity to an existing populated account card. The same direct connection still reconnects to its original card.
- Historical trade replay retains notes and review state and uses account-scoped provider identifiers.

## History import

- MT5 direct and cTrader support the existing **all history** selection. Large snapshots now shrink into manageable transaction batches; the cursor advances only after that batch is committed. Historical backfill does not wait for screenshot capture after every batch.
- cTrader and TradeLocker now subdivide capped responses down to millisecond boundaries. An irreducibly truncated response raises an error rather than silently advancing the cursor.
- MT4 EA 1.01 defaults to `HISTORY_LOOKBACK_DAYS=0` (all loaded history), replacing the 365-day cutoff. The compiled EX4 has been regenerated. Users must download the updated EA and choose **All History** in the terminal. Existing EA input settings are not changed automatically.
- Entries imported before their closing batch are no longer prematurely classified as closed by MT5/TradeLocker projection.
- TradeLocker replay no longer erases an already recorded closed-trade P&L when the response has no realized P&L. A floating P&L is not promoted to a realized result.

## Validation and limits

Local `npm test`: 81 passed; `tsc --noEmit`: passed. MT4 compilation: 0 errors, 0 warnings. Tests cover capped pagination, boundaries, failure on truncation, batch checkpoints, account identity guards, EA binding, and repeat projections for all three direct platforms.

Production read-only checks found one active MT5 connection and no cTrader or TradeLocker connections. All three synchronization services were active. cTrader and TradeLocker authentication/import are therefore code- and fixture-tested, not live-account verified. No test trading accounts, orders, or trades were created in production.

The final runtime audit found that TradeLocker had a running service but its sync flag was disabled. The service now explicitly sets `TRADELOCKER_DIRECT_SYNC_ENABLED=true`. Updated sources and the new MT4 binary were deployed; the app and synchronization workers were restarted. The new application build is `.next-accounts-20261001`, selected by the existing systemd build override. Previous sources and build selection were backed up under `/opt/tradivix/`. The public login page returns HTTP 200 and the MT5 account remains ACTIVE with successful sync and no recorded error.

Known limitations requiring explicit disclosure:

- MT5 **direct** connection is the supported full historical-import path. The separate MT5 key-based EA currently records live events and optional recent-close recovery, not a complete historical backfill.
- MT4 can only read history the broker provides and the terminal has loaded. [Official MQL4 documentation](https://docs.mql4.com/trading/ordershistorytotal).
- Current TradeLocker integration imports historical orders/positions but cannot guarantee complete realized P&L, commissions, and swaps for old trades; those fields are not supplied by the currently consumed history response. Do not represent missing values as exact net results. [Official order-history endpoint](https://public-api.tradelocker.com/reference/getordershistory).
- Data unavailable from a broker cannot be recovered by extending the requested date range. A complete live acceptance test with historical cTrader and TradeLocker accounts is still needed.

Provider pagination reference: [cTrader deal history and hasMore](https://help.ctrader.com/open-api/messages/#protooadeallistreq).
