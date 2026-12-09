# Inguardy Market Intelligence

The module starts at `/dashboard/market-intelligence`. All signed-in users can open the initial features, including users without a current subscription. The admin panel at `/admin/market-intelligence` controls access, instruments, timeframes, session hours and provider options.

## Data sources and activation

| Source | What it supplies | Activation |
| --- | --- | --- |
| Twelve Data | Quotes and OHLC for the watchlist, chart, volatility, price density and sessions | Leave disabled until Inguardy has documented external display and distribution rights for the symbols and fields. Then configure the server flags and select the authorized symbols and timeframes in the admin panel. |
| Inguardy Simulation | Deterministic synthetic scenarios, candles, displayed depth, spread and imbalance | Available by default. Scenario, instrument and timeframe choices reproduce the same sequence on replay. |
| LMAX Demo | Experimental order book snapshots. The demo chart builds candles from observed quote midpoints during the session. | Disabled by default. The admin flag enables internal access. Broader access additionally requires documented LMAX permission and both server redistribution flags. |

The production credential returned HTTP 200 for the Twelve Data EUR/USD daily quote and two one-minute bars. The daily quote included a market-status field and a last-quote timestamp. It omitted bid and ask. The credential establishes connectivity. External display remains disabled because authorization has not been confirmed for this module. Public verified catalog at release is empty.

LMAX Demo returned HTTP 200 for instrument discovery and listed EUR/USD, UK100, USD/JPY, XAU/USD and XTI/USD. Its REST order books returned HTTP 200 with closed, empty books for EUR/USD and XAU/USD. The EUR/USD ticker returned HTTP 204. The WebSocket acknowledged an order-book subscription and returned closed book snapshots. The isolated preview also verified reconnection and automatic resubscription after an intentional socket close. These observations were made during a closed period. Production demo access starts disabled.

- [Twelve Data terms and external display](https://twelvedata.com/terms)
- [LMAX Public Data API documentation](https://docs.lmax.com/public-data-api/)

## Server configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `MARKET_INTELLIGENCE_ENABLED` | `true` | Platform-wide kill switch |
| `LIQUIDITY_RADAR_ENABLED` | `true` | Radar kill switch |
| `PUBLIC_SIMULATION_ENABLED` | `true` | Educational simulation kill switch |
| `TWELVE_DATA_API_KEY` | Existing server credential | Server-side Twelve Data authentication |
| `MARKET_TWELVE_DATA_DISPLAY_AUTHORIZED` | `false` | Enables the Twelve Data adapter when display entitlement and a credential are in place |
| `MARKET_TWELVE_DATA_INTERNAL_TESTING` | `false` | Enables the Twelve Data chart for administrators with a configured server credential |
| `MARKET_TWELVE_DATA_LIVE` | `false` | Allows a LIVE classification when the subscribed feed explicitly includes live entitlement |
| `MARKET_TWELVE_DATA_DELAY_SECONDS` | `900` | Expected upstream latency applied to delayed-data freshness thresholds. Match this to the subscribed feed. |
| `MARKET_TWELVE_DATA_CREDITS_PER_MINUTE` | `6` | Shared PostgreSQL request ceiling for this module. Set it below the account limit to leave room for other provider consumers. |
| `MARKET_TWELVE_DATA_DAILY_BUDGET` | `650` | Maximum daily request reservations for this module, resetting at midnight UTC. |
| `LMAX_DEMO_ENABLED` | Unset, admin opt-in | With no saved row, unset defaults to off. Explicit `false` prevents admin activation. |
| `LMAX_DEMO_PUBLIC_ACCESS` | `false` | Allows the administrator to request broader demo access after provider permission |
| `LMAX_DEMO_REDISTRIBUTION_AUTHORIZED` | `false` | Confirms documented permission for the public-access setting |

Twelve Data uses cached polling. Caches are bounded and shared within the app process. The single LMAX worker keeps one shared provider WebSocket, rate-limits REST requests, and writes the latest normalized state to PostgreSQL at the configured interval. Authenticated browsers receive bounded SSE streams. The demo worker keeps no permanent tick history. Retention applies to the shared latest snapshots, and chart history is limited to observations received during the browser session.

The provider or exchange determines the actual trading status. Session schedules use local weekday hours in Tokyo, London and New York, including daylight saving changes. Schedules do not include venue holidays. The price-density histogram counts available one-minute closes. It cannot establish execution volume, time inside a candle, or resting orders. Volatility calculations use ATR and a historical baseline.

The simulator illustrates displayed order-book behavior using arbitrary units. The replay cannot identify participants or the reason a level disappears. Inguardy AI uses fixed educational explanations for synthetic scenarios and server-provided verified observations for market summaries. Risk Guardian displays verified context when available. Risk scoring and trade execution have no connection to the module.

## Database and worker

Migration `20261129120000_market_intelligence` adds `MarketIntelligenceConfig`, `MarketWatchlist`, and `MarketDemoState`. No existing rows need backfilling. Watchlists reference their owners with cascading deletion. Verified prices are kept in the application cache, and the database holds watchlist identifiers, settings and the latest demo snapshot.

Production runs `inguardy-market-intelligence.service` under systemd with a process lock. Check it with `systemctl status inguardy-market-intelligence.service` and `journalctl -u inguardy-market-intelligence.service`. For a PM2-managed installation, use one forked process from the application directory on Node 22 or later. Use one supervisor per host.

```sh
npx prisma migrate deploy
npx prisma generate
pm2 start src/workers/market-intelligence-worker.ts --name inguardy-market-intelligence \
  --cwd /opt/tradivix/app --interpreter /usr/local/bin/node \
  --node-args="--env-file=.env --import tsx"
pm2 save
```

Production release artifacts, checksums, logs and the prior source archive are under `/opt/tradivix/market-intelligence-release-20261129/`. Production selects a named Next.js build via systemd. Rollback restores the prior build selection and stops the new worker. The additive migration is compatible with the prior build.

## Verification on 2026-11-29

- The initial production build was `.next-market-intelligence-20261129`. The migration applied and Prisma reported that the database schema was up to date. Deployed sources matched the release manifest. The first activation attempt rolled back when Prisma could not read the new migration directory. The release corrected the directory permissions before retrying.
- The existing test suite passed all 115 cases. The 8 Market Intelligence tests passed locally and on the production build host. TypeScript, Prisma validation, targeted ESLint and the Next.js builds passed.
- The isolated preview verified authorized pricing and calculations with labeled fixtures, user-owned watchlists, admin changes, stream access, stale data and verified analytics in AI and Risk Guardian. The LMAX worker used the actual external demo API. An intentional disconnect confirmed reconnection and resubscription.
- Authenticated Chrome checks on the public domain verified dashboard navigation, all six Market Intelligence pages, desktop and mobile candlestick rendering, replay, fullscreen disclosures, the provider-off defaults, AI education and Risk Guardian. The unauthenticated API and admin restrictions also passed.

## Follow-up audit

- Session cards label the previous completed, currently active, and upcoming windows independently. Opening and closing countdowns use the associated window. The displayed prices are labeled with the session they describe.
- The order book starts with up to seven rows per side and shows visible and snapshot counts and quantities. Full depth expands to every available level in the current snapshot. Replay controls stay next to the chart while scrolling, including in fullscreen.
- Twelve Data returned HTTP 200 again for the EUR/USD daily quote and one-minute bars. External display remains pending confirmation of the contracted instruments, timeframes, and display rights. LMAX Demo instrument discovery returned HTTP 200 from the application host. The shared preview worker verified WebSocket subscription and automatic resubscription after an intentional disconnect.
- The production audit build `.next-market-intelligence-audit-20261129` is active. The release applied seven source files and required no database migration. Checksums, build logs and the prior source archive are under `/opt/tradivix/market-intelligence-audit-20261129/`.
- Authenticated Chrome passed all six pages on desktop and mobile, plus the 320 px drawer, full-depth toggle, sticky replay controls, weekend session dates, local-time conversion and fullscreen disclosures. Isolated tests exercised authorized-price fixtures, LMAX admin restrictions, and submitted a synthetic payload. The journal model request excluded that payload, and Risk Guardian produced the same evaluation.
- TypeScript, the production build, all 115 existing tests and all 9 market tests passed. Repository lint passed with existing warnings. Targeted lint was clean.

## TradingView on Live Market Chart

The signed-in chart page opens the official TradingView Advanced Real-Time Chart. It defaults to OANDA gold and includes presets for OANDA silver and EUR/USD plus Coinbase BTC/USD and ETH/USD. TradingView supplies symbol search, timeframes, indicators and drawing tools. Inguardy supplies the responsive frame and fullscreen control. Changing the dashboard theme reloads the hosted chart with the selected preset.

TradingView documents OANDA and Coinbase under the data available for website widgets. Availability and timing are subject to TradingView and its providers. Keep the widget's branding and attribution visible. Inguardy uses the hosted widget solely for display, and its market data stays inside the widget.

- [TradingView Advanced Real-Time Chart](https://www.tradingview.com/widget-docs/widgets/charts/advanced-chart/)
- [TradingView widget coverage](https://www.tradingview.com/widget-docs/markets/worldwide/)
- [TradingView terms and attribution](https://www.tradingview.com/policies/)

Administrators can switch to the existing Twelve Data chart when `MARKET_TWELVE_DATA_INTERNAL_TESTING=true` and `TWELVE_DATA_API_KEY` is configured. The server authorizes the chart request and uses the configured instruments, or XAU/USD and EUR/USD when the list is empty. This switch applies to the chart only. Customer access to the custom chart requires documented external display rights, `MARKET_TWELVE_DATA_DISPLAY_AUTHORIZED=true`, a configured server credential and an enabled Twelve Data provider with authorized symbols and timeframes. The production release uses the existing named Next.js build and systemd override process. It requires no schema migration.

Production build `.next-tradingview-chart-20261129` was verified with regular and administrator sessions. All five presets, theme switching, attribution, fullscreen, and the 320 px layout passed. The administrator chart returned quotes and candles for XAU/USD and EUR/USD. The regular-account chart API returned no Twelve Data values. The previous build, source backups, and release checksums are recorded in `/opt/tradivix/tradingview-chart-20261129/`.

## November 29 post-implementation audit

The independently tested production credential authenticated as Twelve Data Basic. The application runs under `inguardy-app.service` in systemd. The probe resolved the active service environment and used the server credential in an authorization header. It recorded response codes, availability, timestamps, and usage, with the key and market prices omitted.

| Instrument | Quote | Two 15-minute OHLC bars |
| --- | --- | --- |
| EUR/USD | HTTP 200 | HTTP 200 |
| XAU/USD | HTTP 200 | HTTP 200 |
| GBP/USD | HTTP 200 | HTTP 200 |
| USD/JPY | HTTP 200 | HTTP 200 |
| XAG/USD | HTTP 404, subscription restriction | HTTP 404, subscription restriction |

EUR/USD also returned two valid bars at 1 minute, 5 minutes, 30 minutes, 1 hour, 4 hours, and 1 day. This establishes those interval entitlements for EUR/USD. The other three successful symbols were verified at 15 minutes. Successful quote responses included a recent provider timestamp and omitted bid and ask. The probe made 18 calls over three minute windows, including two usage checks. The account reported 8 credits per minute, 800 per UTC day, and 30 used at the final probe check.

The Market Data Control Center renders stored status on load. Administrators can explicitly verify authentication and account usage, test the quote and selected interval for an instrument, and save the internal testing toggle. The server configuration remains the upper bound for internal and customer access. Status includes sanitized failure categories, timestamps and the latest instrument checks. PostgreSQL shares request reservations and backoff across application processes. Successful market responses remain in bounded application memory. Concurrent requests for the same data within one process share the in-flight request. The module budgets 6 per minute and 650 per day and suspends polling in hidden tabs. Diagnostics, chart access and customer commercial display have separate gates. [Market Data Control Center](https://inguardy.com/admin/market-intelligence)

The TradingView chart keeps its official attribution and offers grouped search over seven OANDA currency pairs, two OANDA metals, and two Coinbase crypto pairs. The Inguardy symbol and timeframe controls save preferences per account in the browser. TradingView manages interactions inside its frame and a reload starts a new widget session.

Market Overview, Volatility Heatmap and Price Density Map offer explicit opt-in fictional displays. The sample data is generated independently in those components. Session Analysis adds Sydney alongside Tokyo, London and New York, with indicative weekday windows, a 24-hour overlap view, and N/A for unavailable price statistics. Sydney is appended to the settings array so existing session overrides retain their original meaning. Liquidity Radar keeps the replay scenarios and displays the simulation disclosure with its sticky controls.

Public Twelve Data display remains disabled in Market Intelligence. Express coverage for relevant instruments, display, redistribution, retention, and intended uses is required before enabling it. The older backtest and AI Market Radar modules have an independent Twelve Data path using the shared credential. Their entitlement review remains open.

- [Twelve Data credits and usage](https://twelvedata.com/docs/advanced/batch-requests)
- [Twelve Data data license and external display](https://twelvedata.com/terms)
- [TradingView widget market coverage](https://www.tradingview.com/widget-docs/markets/worldwide/)

The release modifies these files and applies no schema migration.

- Dashboard route `src/app/(market)/dashboard/market-intelligence/[[...view]]/page.tsx` and both dashboard and admin Market Intelligence `route.ts` files.
- Responsive drawer accessibility in `src/components/dashboard/DashboardShell.tsx`.
- `src/components/market-intelligence/` files `MarketWorkspace.tsx`, `MarketSamples.tsx`, `TradingViewChart.tsx`, `MarketAdmin.tsx`, `LiquidityRadar.tsx`, and `market.css`.
- `src/lib/market-intelligence/` files `analytics.ts`, `education-samples.ts`, and `market-intelligence.test.ts`.
- `src/server/market-intelligence/` files `settings.ts`, `provider.ts`, `provider-transport.ts`, and `chart-feed.test.ts`.
- Local configuration and release notes in `.env.example` and `docs/market-intelligence.md`.

Production runs `.next-market-post-audit-20261129`. Its checksums, preceding source archive, and independently collected provider audit are under `/opt/tradivix/market-post-audit-20261129/`. The release followed the named-build systemd procedure. Removing the new build override and selecting the previous build restores the prior application. The telemetry row uses the existing settings table.

TypeScript, lint, 115 existing tests, 14 Market Intelligence tests, and the production build passed. All 11 widget presets rendered in preview. Live browser verification covered all six pages at 360, 390, 430, 768, and 1440 px in both themes, chart preference restoration, TradingView interval, RSI and drawing interaction, fullscreen, sidebar, and Radar replay. It also verified all five production instrument diagnostics, permissions, and authenticated route smoke checks for journal, accounts, AI, Risk Guardian, and subscriptions. The production credential was absent from 228 client assets and the checked authenticated responses. An isolated two-process test shared a one-credit PostgreSQL budget, and an existing three-session configuration retained its custom values when Sydney was added.

## Global Twelve Data safety release

Production uses a Basic credential. The vendor documents business API evaluation for Basic and treats external display, redistribution, and customer-facing AI as separate permissions. Production has no verified display, redistribution, AI-processing or durable price-cache grants. Authorized administrators can run server-side diagnostics and receive availability, observation timestamps, and credit usage. Raw Twelve Data prices stay out of customer and administrator charts on Basic.

| Consumer | Previous requests or dependence | Released treatment |
| --- | --- | --- |
| Market Intelligence | Quote and time series for overview, watchlist, chart, volatility, density and sessions | Provider price views require rights for this module. TradingView and labeled demos remain independent. |
| Admin diagnostics | Quote, time series with three bars, and API usage | Active for authorized internal evaluation. Cached results contain operational metadata and no price values. |
| Backtesting | Time series for initial and alternate chart windows, including two USD legs for the gold cross | Provider endpoint requires replay display rights. Authorized OHLC files replay in the browser and can be restored there through the saved session. |
| AI Market Radar | Time series for both analyze and zones, including derived prices and AI context in the zones service | Provider features require the scope for both data display and AI processing. The zones workflow can explain historical levels derived from authorized user uploads. Current inputs and provider-derived results are never substituted with a generated dataset. Browser storage keeps the user's selections and omits prior market payloads. |
| Market Intelligence education | Time series for its optional verified-data summary | Separate scope for derived output. Educational explanations remain available. |
| Risk Guardian | Time series for its optional market context panel | Separate scope for read-only context. Risk evaluation and account synchronization have their existing inputs. |
| Background workers and schedules | No active Twelve Data caller found in app workers or deployed cron and systemd configurations | LMAX, alerts, account synchronization and TradingView have their own sources. |

One PostgreSQL ledger reserves credits across all application processes. Quote and time series cost one credit per symbol and API usage costs one per call. A symbol batch reserves its full weight atomically. Successful cache hits require zero additional reservations. The hard caps are 6 credits per minute and 650 per UTC day. The admin table shows reservations by consumer and carries any earlier unassigned same-day reservations forward. Provider quota responses and transient failures trigger shared backoff. Market pages stop polling when they receive an unavailable-provider result, and persisted demo mode mounts only simulated views.

Future provider uses require an agreement reference in `TWELVE_DATA_LICENSE_REFERENCE` and an explicit module in `TWELVE_DATA_LICENSED_USES`, plus a verified non-Basic plan for the configured credential. Keep `TWELVE_DATA_PERSISTENT_CACHE_SECONDS=0` until the agreement explicitly covers database storage, expiration and backups. Raw response reuse across processes is conditional on that separate storage grant. Diagnostic metadata is deduplicated and cached across processes on the current plan. The production database keeps the existing telemetry row and contains no newly persisted raw provider responses.

The three educational pages share a per-account browser mode preference. A fresh preference starts in Authorized Market Data and the empty state offers Explore Educational Demo. Both explicit selections persist across navigation and refresh. The disclaimer stays with the educational content.

Imported backtests accept 40–5,000 complete UTC OHLC candles at the selected interval. The data stays in the browser's IndexedDB under the saved session. Existing legacy sessions retain settings, trades and reports. To run a new replay after provider access is restricted, the user can select an authorized file. The imported AI analysis is a separate flow with explicit permission to upload the data and generate a historical explanation.

Production build `.next-market-data-safety-20261129` passed live verification. The independent staging processes shared a three-symbol batch, reached six global credits, and rejected the next request without a reservation. A second staging test advanced the daily counter from 649 to 650 and rejected the next call. Production diagnostics reserved three new Admin diagnostics credits. Market Intelligence price views, backtesting, AI Market Radar, market education and Risk Guardian each reserved zero credits during live verification. The Basic credential was absent from 228 client assets and from the checked authenticated admin, chart and replay responses.

TypeScript, lint, 132 automated tests and the production build passed. Live browser checks covered explicit demo selection and restoration, TradingView, sessions and Radar at 360 and 1440 px. CSV replay advanced and restored after refresh, and the saved legacy report and ownership restrictions passed. The AI Radar import ran with a mocked model in staging. Live checks verified the import controls and the provider access gate. Journal, accounts, AI Assistant, Risk Guardian and subscription routes passed live smoke checks. No schema migration was required. Release sources, hashes, and the prior source archive are in `/opt/tradivix/market-data-safety-20261129/`.

- [Twelve Data commercial and personal usage](https://support.twelvedata.com/en/articles/5332349-commercial-and-personal-usage)
- [Twelve Data external display and retention terms](https://twelvedata.com/terms)
- [Twelve Data batch credit weights](https://twelvedata.com/docs/advanced/batch-requests)

## Files

- Dashboard route, layout, loading and error states in `src/app/(market)/dashboard/market-intelligence/`
- Market data, watchlist, SSE and education endpoints in `src/app/api/market-intelligence/`
- Admin page and settings API in `src/app/admin/market-intelligence/` and `src/app/api/admin/market-intelligence/`
- Chart, radar, analytics, admin, education and risk components in `src/components/market-intelligence/`
- Analytics, simulation, types and educational topics in `src/lib/market-intelligence/`
- Settings, authorization, provider, LMAX client and shared state in `src/server/market-intelligence/`
- Worker and systemd unit in `src/workers/market-intelligence-worker.ts` and `ops/systemd/inguardy-market-intelligence.service`
- Existing dashboard, journal and admin navigation, AI and Risk Guardian entry points, middleware, Prisma schema and environment example
