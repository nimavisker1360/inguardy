# AI Strategy Backtesting

Open **Dashboard → Backtesting → AI Backtest**. Use **Market Replay** to return to the separate manual replay workspace.

1. Describe a strategy in your own language or select an active Strategy / Playbook. Pick a popular Forex, metals, energy, index, or crypto symbol, choose an exact symbol from your MT5 account, or enter a custom symbol. Set the timeframe and choose an AI response language or automatic detection.
2. Select **Extract rules**. Answer clarification questions or revise unsupported instructions. Review the editable indicator, entry, exit, risk, and session rules.
3. Choose a connected MT5 source or upload an authorized OHLC file. Set inclusive UTC dates, capital, instrument specifications where required, and estimated costs. Add a later out-of-sample period to evaluate the same rules with a separate starting balance.
4. Approve the reviewed settings and select **Run backtest**. The history panel and run URL restore queued tasks and reports after refresh.
5. Open a trade in the log to view its signal, simulated prices, stop, target, and costs. Select **Explain result** to request an explanation of the computed report. **Edit and rerun** starts a revised test using the saved rule extraction and can reuse the saved CSV.

## Rules and data

Rules use a versioned, bounded JSON schema. The model handles natural language and clarification. The worker interprets only supported rule operators and calculates the report from historical prices.

- EMA, SMA, RSI, ATR, prior range highs/lows, crosses and comparisons, OR groups of AND conditions, long and short entries, and separate exit conditions.
- Market entries at the next observed open after the signal candle closes, fixed and ATR distances, R-multiple targets, fixed lots and percentage risk, session hours and daily entry limits. Review whether a new entry can occur at the same open as a signal-based exit. Percent risk is calculated while flat, when balance and equity agree. A position below the minimum lot is skipped.
- M5, M15, H1, H4 and D1. Higher-timeframe indicators use completed UTC buckets constructed from the lower timeframe. EMA, RSI and ATR have a minimum warm-up of three periods plus two bars. The run stops when required warm-up or market coverage is missing.
- MT5 uses the existing authenticated history bridge and synchronized specification for the exact broker symbol. The broker can require the selected account to be open and active in the terminal. Supported date ranges depend on the instrument, the broker's retained history and the bridge. Popular symbols are shortcuts for setting up a test, with coverage determined by the selected data source.
- The CSV reader supports OHLC with optional volume and explicit timestamp offsets, plus a fixed UTC offset for unzoned files. The supported data window is bounded to 24,000 timeframe slots per requested period. A run keeps the user's uploaded file for reruns and the validated candle snapshot for charting and reproducibility.
- Coverage uses the New York weekly Forex schedule, around-the-clock crypto hours, or same-day custom market hours. Specify holidays and broker-specific gaps in the exceptional closures control. Files with nonuniform candle timestamp grids need UTC-aligned re-exports.
- Fills use OHLC and estimated spread, slippage and commission. When stop and target are both touched within a bar, the engine applies stop-first and counts the event. Account-currency conversion uses an explicitly supplied constant rate when the currencies differ. Tick-sequence fills, automatic exchange calendars and futures contract rolls are outside the first release.

The run stores its approved rules, engine version, SHA-256 dataset fingerprint, validated inputs, trades, rejected signals and equity. Max drawdown measures peak-to-trough candle-close marked equity. A missing denominator or sample is shown as N/A.

## Operations

- Apply additive migration `20261209120000_ai_strategy_backtest` and regenerate Prisma Client before starting the new build.
- `inguardy-ai-backtest.service` polls PostgreSQL, claims queued tasks atomically, and shares the app's existing OpenAI credential via `/etc/inguardy/openai.env`. The database and MT5 bridge settings come from the existing application `.env` file.
- AI interpretation and explanation consume the existing plan's shared AI allowance. Running reviewed rules and reviewing results are deterministic and use the separate backtest rate limit. Interrupted AI tasks require explicit retry. A simulation whose worker lease expires can be reclaimed once.
- Check `systemctl status inguardy-ai-backtest` and `journalctl -u inguardy-ai-backtest`. Use `npm run test:ai-backtest` for focused rules, simulation, coverage and warm-up tests.
