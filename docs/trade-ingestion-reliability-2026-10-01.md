# Trade ingestion reliability review — 2026-10-01

This review covers the local workspace. Existing account/history fixes were retained. No production deployment, production data repair, or live trading operation was performed during this review. The earlier account-connections audit describes a separate prior deployment; it does not establish deployment of the changes below.

## Connection and ingestion paths

| Platform | Connection | Ingestion and persistence |
| --- | --- | --- |
| MT4 | Account-specific EA key; account number binding | EA heartbeat and trade events → `/api/mt5/journal` → account-scoped tickets and event deduplication |
| MT5 EA | Same authenticated journal API | Open/update/partial-close/close events; pending screenshots attach to the recorded position |
| MT5 direct | Server/login and encrypted credentials; Python bridge checks account identity | Sync worker/manual sync → broker deals and positions → trade projection; deals, trades, telemetry and history checkpoint commit together |
| cTrader | OAuth callback and account discovery; encrypted shared grant | Worker/manual sync → paginated deal history and open positions → account-scoped trade projection and transactional checkpoint |
| TradeLocker | Environment/server login, account selection and encrypted tokens | Worker/manual sync → order history, executions and open positions → trade projection and transactional checkpoint |
| File import | Authenticated upload, feature access and file-size validation | MT5 HTML / supported Excel-compatible input → parsed rows → account-scoped inserts/updates in batches |

Connection workers and manual synchronization use database leases. Provider history pagination and checkpoint tests from the earlier audit remain in the suite.

## Changes in this review

- **MT4/MT5 EA:** lock the account row before reading and accumulating event values. Do not merge distinct position tickets by similar timestamps/prices/volumes. A delayed open/update/partial close cannot reopen an already closed position. Delayed distinct deals add their costs/proceeds once; older closes preserve the final close timestamp/price. Deduplicate a deal even when recovery changes its label from partial close to close.
- **MT5 direct:** a previously observed open position can now close when its opening deal predates the requested history window. Include realized partial-close proceeds, fees and swap alongside the remaining floating result.
- **cTrader:** serialize refresh of the shared rotating OAuth token using a database row lock, then reread the grant. Token failures now update sync diagnostics without moving the history cursor. Preserve an explicit zero unrealized result; preserve observed lot size when only closing deals are available.
- **TradeLocker:** preserve an observed position's direction, entry price, opening time and volume when history contains only its exit. A transient refresh failure remains retryable rather than requiring new credentials. Token writes require current lease ownership; the token lease outlasts bounded HTTP retries. Missing numeric fields remain unknown rather than becoming zero.
- **File import:** remove deletion based on absence from a partial report; import beyond 500 rows in transactions of 100; serialize concurrent uploads for the same user; use an explicit ticket without falling back to price/time matches; preserve journal annotations on replay. Parser deduplication includes account scope. Explicit BUY/SELL values are retained even when fees make net P&L negative. Breakeven closed trades with protection levels are retained.

## Validation

- `npm test`: **93 passed** (baseline: 81). Includes both MT4 and MT5 EA retries/reordering, 501-row import/replay, separate account/ticket identities, zero P&L, closing-only snapshots, partial-close proceeds, OAuth rotation and retryable token failures.
- `npm run typecheck`: passed.
- `.venv-mt5/Scripts/python.exe -B -m unittest discover -s workers -p test_mt5_bridge_server.py`: **14 passed**.
- Production build: result recorded after completion below.

Persistence tests use in-memory transaction/provider doubles; they do not constitute a live database concurrency or broker acceptance test. No database migration is required for these changes.

## Remaining acceptance requirements and limits

- Test actual connect/reconnect, an existing open position closing, partial closes and history reconciliation with representative accounts on each platform before claiming live acceptance. No live-account connection was tested in this review.
- Broker availability, permissions, loaded terminal history, enabled workers and credentials remain runtime dependencies. MT5 EA live events are not a substitute for the direct connection's full historical backfill.
- TradeLocker history projection still cannot provide missing realized P&L/commission/swap. An order-history row is not a complete account statement. [Official order-history endpoint](https://public-api.tradelocker.com/reference/getordershistory).
- cTrader monetary fields use provider money digits and closing-deal details. [Official model definitions](https://help.ctrader.com/open-api/model-messages/#protooaclosepositiondetail).
- File imports now commit bounded batches. If a later batch fails or the request times out, earlier batches remain saved; replay the same file to resume through idempotent ticket matching. Rows without provider identifiers remain dependent on fallback matching, and heterogeneous MT5 report layouts still need representative fixture/live-report testing.
- These changes prevent the covered failures on future ingestion. They do not automatically reconstruct previously deleted records or repair historical records already corrupted by earlier behavior.
