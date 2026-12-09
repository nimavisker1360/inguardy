# Replay past history — 2026-10-31

Deployed to https://inguardy.com/dashboard/backtest on 2026-10-31.

New replays load up to seven calendar days before the initial visible candle. The replay candle count remains independent (300, 500 or 1000). The API requests enough context for the selected timeframe, then trims older context using actual timestamps, including weekend gaps. Limited provider history can produce a shorter window.

The chart initially fits the available past context. Advancing a candle preserves zoom and follows the current candle when it is visible; panning into past history keeps that view in place.

Existing saved sessions retain the legacy 200-bar context, keeping their stored position indices valid. Clicking Load replay creates a new session with the seven-day setting. Restarting and restoring preserve the session's setting.

Applied `prisma/migrations/20261031110000_replay_week_history/migration.sql`, regenerated Prisma Client, and built/deployed the app. The migration adds `BacktestSession.historyDays` with default 0 for existing sessions; the create-session API explicitly stores 7 for new sessions. The production Prisma schema was merged with this field; unrelated local changes were excluded.

Validation: 18 targeted tests passed locally and on the server; local TypeScript passed; targeted ESLint passed with two existing effect-dependency warnings. A real headless Chrome check passed for initial history fitting, zoom retention on advance, stable past-history panning, timeframe refitting, and absence of browser exceptions. Browser checks used synthetic candles.

Live checks passed for public JavaScript bundles, authentication protection, authenticated session creation/save/restore, legacy session history, and rejection of unsupported history settings. The real XAUUSD M15 provider returned 481 visible past candles spanning exactly seven calendar days, plus 500 hidden replay candles. The authenticated Market Replay page returned HTTP 200. Existing two replay sessions and two simulated trades were preserved. Temporary verification users and their records were removed.

Release artifacts, private database-record backup, previous sources/service overrides, build/migration/test/deployment logs: `/opt/tradivix/replay-week-release-20261031/`. Active build: `/opt/tradivix/app/.next-replay-week-20261031`, selected by `/etc/systemd/system/inguardy-app.service.d/zzzzz-replay-week-build.conf` for `inguardy-app`. Previous build: `.next-analysis-20261031`. Removing only the new override and restarting the service selects that prior build; the additive database column is compatible with it.
