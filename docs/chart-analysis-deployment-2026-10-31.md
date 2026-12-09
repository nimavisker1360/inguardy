# Trade chart analysis deployment — 2026-10-31

Deployed to https://inguardy.com. The trade review chart now follows the supplied TradingView reference: a cream light canvas, blue/black candles, a left drawing toolbar, compact symbol/timeframe and OHLC headers, indicator controls, and functional range/scale controls. It uses the existing Lightweight Charts 5.2 integration and market data provider.

## Behavior

- Ten drawing tools: trend line, ray, horizontal/vertical lines, parallel channel, Fibonacci retracement, rectangle, brush, text, and price/time measurement.
- Drawings use timestamp/price anchors, including interpolation across market-session gaps and extrapolation into the right margin. Panning, zooming and resizing reproject the anchors instead of moving stored pixel coordinates.
- Selection and handle editing, line colors/thickness/styles, object tree, hide/lock, delete, undo/redo, keyboard shortcuts, and candle OHLC magnet snapping.
- EMA 20/50/100/200, RSI 14 and MACD 12/26/9, optional volume, candlestick/line presentation, appearance controls, percentage/log scales, available-history ranges, trade fitting, fullscreen, and PNG export including drawings.
- Analysis is stored per trade with separate drawings for each timeframe. Authenticated GET/PUT endpoints check trade ownership and validate document structure/size. A new nullable `TradeJournalMetadata.chartAnalysis` JSONB column stores the document independently of existing journal fields.
- Debounced, serialized saves report their actual state. Pending browser drafts recover after save failures; failed initial loads disable drawing edits until retry succeeds. Notes and P&L tabs remain available.

## Validation

- TypeScript and targeted ESLint checks passed.
- Seven indicator/anchor/validation tests passed. The new suite is included in `npm test`.
- Headless Chrome checks passed for rendering; pan-stable anchors; handle dragging; undo/redo; drawing tools; lock/hide; RSI/MACD; server-backed document reload; timeframe isolation; failed-save recovery; PNG downloads; fullscreen; mobile/dark layouts; and absence of browser exceptions.
- Additional browser checks passed for preserving notes when switching tabs and retrying a failed initial load without overwriting server data.
- Real local HTTP API tests passed for authentication, GET/PUT ownership isolation, validation, oversized payload rejection, database persistence, private cache headers and preservation of unrelated journal fields. Temporary test users and related records were removed.
- Production build succeeded. The public domain serves the new trade chart bundles; login returns HTTP 200, analysis GET/PUT reject unauthenticated requests with HTTP 401, and the previous English psychology default remains available.
- Production source and migration SHA-256 hashes match the local files. No temporary preview route was deployed.

## Production release

- Build: `/opt/tradivix/app/.next-analysis-20261031`.
- Service: `inguardy-app`, selected by `/etc/systemd/system/inguardy-app.service.d/zzzz-chart-analysis-build.conf`.
- Migration: `20261031100000_add_trade_chart_analysis`.
- Sources, prior schema/service configuration, private metadata backup, build logs and final source archive: `/opt/tradivix/chart-analysis-release-20261031/`.
- Previous build: `.next-checklists-20261031`. Removing the new service override and restarting the service selects that build; the additive nullable column is backwards compatible.

Only chart sources, their validation/tests, the Prisma schema and this migration were uploaded. Unrelated workspace changes were excluded.
