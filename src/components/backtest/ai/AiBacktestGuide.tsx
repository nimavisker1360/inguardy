import { BookOpen, ChevronDown } from "lucide-react";

export function AiBacktestGuide() {
  return (
    <details lang="en" dir="ltr" className="group rounded-xl border border-violet-200 bg-violet-50/60 dark:border-violet-500/25 dark:bg-violet-500/10">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold text-violet-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500 dark:text-violet-200 [&::-webkit-details-marker]:hidden">
        <BookOpen size={16} aria-hidden="true" className="shrink-0" />
        <span className="flex-1">How to use AI Backtest</span>
        <ChevronDown size={16} aria-hidden="true" className="shrink-0 group-open:rotate-180" />
      </summary>
      <ol className="mx-3 mb-4 list-decimal space-y-4 border-t border-violet-200 ps-5 pt-4 text-sm leading-relaxed text-slate-700 marker:font-semibold dark:border-violet-500/25 dark:text-slate-200 sm:mx-4">
        <li className="space-y-1.5 ps-1">
          <h3 className="font-semibold text-slate-900 dark:text-white">Describe your strategy</h3>
          <p>Under <strong>Strategy / Playbook</strong>, select an existing Playbook or choose <strong>Write a new strategy</strong>. In <strong>Describe your strategy</strong>, specify when to enter, when to exit, and how large each position should be.</p>
          <p>Here’s an example you can paste into the form.</p>
          <blockquote className="rounded-e-lg border-s-2 border-violet-400 bg-white/80 px-3 py-2 dark:bg-slate-950/50">
            On XAUUSD M5, go long when EMA 9 crosses above EMA 21 on a closed candle. Enter at the next candle’s open. Use a stop 3.00 below the filled entry price, a target 6.00 above it, and a fixed size of 0.10 lots. Ignore new entry signals while a position is open. Allow entries from 08:00 to 16:00 Europe/London. Keep any open position after the session ends until it reaches the stop or target.
          </blockquote>
        </li>
        <li className="space-y-1.5 ps-1">
          <h3 className="font-semibold text-slate-900 dark:text-white">Choose the market and extract the rules</h3>
          <p>For this example, select <strong>XAUUSD</strong> under <strong>Symbol</strong> and <strong>M5</strong> under <strong>Timeframe</strong>. Inguardy sets <strong>Market</strong> to <strong>Other market</strong> for this preset. If your MT5 broker uses a different name for gold, select the exact broker symbol and use it in your strategy description.</p>
          <p>Set <strong>AI response language</strong> to <strong>English</strong>, then click <strong>Analyze strategy</strong>. Answer any follow-up questions and check the extracted entry, exit, sizing, and session rules. You can edit them before running the test.</p>
        </li>
        <li className="space-y-1.5 ps-1">
          <h3 className="font-semibold text-slate-900 dark:text-white">Set up the historical data and run the test</h3>
          <p>Choose <strong>Inguardy Market Data</strong> for an available historical period without a broker account. Check the actual UTC dates and the simulation costs. You can also select <strong>My MT5 Broker</strong> or <strong>Upload CSV</strong>. Use <strong>Advanced settings</strong> to review contract specifications, market hours and cost assumptions.</p>
          <p>For <strong>Other market</strong>, confirm the instrument’s trading hours. These hours tell Inguardy when to expect historical candles. The session in your strategy controls when it can open positions.</p>
          <p>Confirm that you’ve reviewed the settings, then click <strong>Run backtest</strong>.</p>
        </li>
        <li className="space-y-1.5 ps-1">
          <h3 className="font-semibold text-slate-900 dark:text-white">Review the results and try a variation</h3>
          <p>Check <strong>Net P&amp;L</strong>, <strong>Win rate</strong>, <strong>Max drawdown</strong>, and the <strong>Equity curve</strong>. Click a trade’s timestamp in the <strong>Trade log</strong> to see its entry, exit, stop, and target on the chart. Select <strong>Explain result</strong> for an AI explanation based on the calculated report.</p>
          <p>Use <strong>History</strong> to reopen a saved run. To compare a change, select <strong>Edit and rerun</strong> and adjust one rule, such as the stop distance. You can also add an <strong>out-of-sample period</strong> to test the same rules on a separate stretch of historical data.</p>
        </li>
      </ol>
    </details>
  );
}
