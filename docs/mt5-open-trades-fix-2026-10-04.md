# MT5 open trades and duplicate capture review — 2026-10-04

## Live findings

- The screenshot's 51 trades match production: 27 on the current BlueGuardian account (10 CLOSED, 17 OPEN), and 24 CLOSED on the disabled prior connection.
- The enabled account's last successful sync was 2026-10-02T13:31:05Z. The bridge now reports that the desktop MT5 terminal is closed. The user was asked to open the existing BlueGuardian terminal for broker reconciliation.
- No duplicate trade groups with the same account, symbol and opening timestamp, or duplicate ENTRY/EXIT screenshot rows, were found during the read-only audit. The user's meaning of “two outputs” remains unconfirmed.
- Production's previous projector skipped exit-only histories when no opening deal had been stored, even for positions already observed as open. Future live positions were observed but their historical entries/exits were absent from stored deals.

## Changes

- Request history by stable position ID for stored open positions absent from the broker's current open-position list. Recovered history is separate from normal date-window history, so it cannot distort the bounded-import checkpoint. Deduplicate broker deal IDs before persistence; database replay remains idempotent.
- Preserve observed opening details when only an exit is available. Close a trade after its exited volume covers the entry volume; retain closed state when history is incomplete. Include realized partial-close proceeds in an open trade's result.
- Refuse reentrant lease acquisition from the same worker, renew leases between batches, validate broker account identity, and require current lease ownership under a connection row lock before committing.
- Serialize ENTRY/EXIT screenshot creation with a database transaction and trade-row lock. Concurrent direct, EA and manual uploads update the existing stage record.
- Manual sync passes its lease owner through to the sync service.

## Validation

- `npm test`: 100 passed.
- `npm run typecheck`: passed.
- Python bridge suite: 18 passed.
- Actual local PostgreSQL concurrency check: 12 concurrent EXIT uploads produced one row; 12 concurrent requests from the same lease owner produced one successful acquisition. Temporary local fixture records were removed.
- Actual local PostgreSQL sync check with a simulated bridge: an observed OPEN trade with no stored broker deals recovered its complete position history outside the current date window and became CLOSED with net P&L 96. A second sync created zero extra deals and retained the journal note and review state. The test database uses Europe/Istanbul; the SQL lease check compares against UTC to match Prisma's timestamp storage.
- Selected production regression tests: 14 passed.

## Deployment and remaining work

- Selected MT5 and screenshot files were deployed to `/opt/tradivix/app`; unrelated workspace changes were excluded. No schema migration was required.
- Final production build: `.next-trades-20261004T055529Z`. Source/build-selection backup: `/opt/tradivix/mt5-trades-backup-20261004T055529Z`.
- Production build succeeded. Both application and MT5 worker restarted successfully; `/login` returned HTTP 200. Deployed sync and screenshot sources match local SHA-256 hashes.
- The supervised Windows bridge restarted with the updated position-history contract and its health endpoint returns `ok: true`.
- Final live audit still shows 17 OPEN records because the desktop terminal is unavailable. The worker continues to retry and will run position reconciliation after the user opens the connected BlueGuardian terminal. No historical OPEN record was forcibly marked CLOSED or assigned an invented exit result.
- The reported “two outputs” was not reproduced in stored trades or screenshot rows. Concurrent stage persistence is fixed, but confirming a separate display/export issue requires the user's clarification.
