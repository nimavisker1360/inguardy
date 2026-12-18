# MetaTrader 5 data in Liquidity Radar

Liquidity Radar reads from the managed Windows Python bridge through its existing authenticated SSH tunnel. The direct connector already reads account information, orders, deals, positions, and replay candles. The separate Trade Journal Recorder Expert Advisor sends journal events. Its download and protocol keep their existing versions.

## Use and verify a connected terminal

1. In Trading Accounts, connect or resume a direct MT5 account. On the bridge computer, keep its broker terminal open and signed in to that account. The market-data reader attaches to a running terminal whose login and server match the linked account.
2. Show the instrument in MT5 Market Watch. In Liquidity Radar, choose **Use real market data**, the trading account, and the exact Market Watch name, including any broker prefix or suffix.
3. During a quoting session, compare the bid and ask with Market Watch. Check the UTC quote time, spread in quote price units, and independently reported depth status. For a symbol returning volume-bearing depth, compare the displayed levels and quantities with the broker terminal.
4. Switch symbols or close the terminal and check that the live values clear. Open the terminal again and confirm collection resumes without a change being inferred across the interruption. Saving a note requires a separate submit action.

MT5 supplies the book on behalf of the broker. OTC books can be broker-derived. The Radar uses volume-bearing buy and sell entries, preserves fractional quantities in lots, and shows up to 20 price levels per side. An empty book can be temporary. “Unsupported” requires the terminal API to return its unsupported-method error. [MetaTrader Depth of Market](https://www.metatrader5.com/en/terminal/help/trading/depth_of_market) · [Python market book](https://www.mql5.com/en/docs/python_metatrader5/mt5marketbookget_py)

## Bridge deployment and limits

The Windows bridge advertises `marketDataVersion: 1` at its existing loopback health endpoint. Deploy `workers/mt5_bridge_server.py` and `workers/mt5_market_data.py` together to the workspace used by `ops/windows/Start-InguardyMt5AutoSync.ps1`, then restart the supervised Python bridge. Leave MT5 running. Keep the existing shared bridge secret configured at both ends. The Linux web service sends authenticated requests through the existing tunnel and rejects unowned or inactive accounts. Its MT5 market requests contain the server-owned broker identity and a symbol, with no broker password. An older bridge returns an upgrade state in Radar and continues to support the established trade and replay operations.

`MT5_RADAR_POLL_MS` defaults to 3000 ms and is bounded to 2500–10000 ms. Each request reads one visible symbol and releases its book subscription before returning. A single concurrent market request and per-connection throttling bound the bridge workload. The web process keeps up to 15 minutes of recently observed chart bars and events in bounded memory. It writes a market observation only when the user submits a note. Quote timestamps come from MT5, book timestamps identify collection time, and server receipt times are independent. Quotes older than 20 seconds and depth reads older than 12 seconds are stale. Duplicate ticks retain their original receive time.

If a broker’s tick clock differs from UTC, verify the offset against a synchronized clock during active quoting. Configure `MT5_MARKET_CLOCK_OFFSETS` in the Windows bridge environment as a JSON object from exact broker server names to offsets in minutes, for example `{"Broker-Server":120}`. Radar subtracts the verified value from quote timestamps. Servers outside the mapping use the existing `MT5_TIME_OFFSET_HOURS` default. Review the configured offset when the broker changes its clock or daylight saving schedule. The market-data mapping applies only to Radar quote timestamps.

The chart groups sampled quote midpoints into one-minute bars by server collection time. Spread increases use the existing 25% threshold, depth decreases use 30%, and balance shifts use 25 percentage points. Depth comparison requires the same two-sided displayed price range, and comparisons restart after source changes or collection interruptions. [Python tick API](https://www.mql5.com/en/docs/python_metatrader5/mt5symbolinfotick_py)
