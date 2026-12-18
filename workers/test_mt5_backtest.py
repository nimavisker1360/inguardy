import unittest
from unittest.mock import MagicMock, patch
from types import SimpleNamespace
from datetime import datetime, timezone
from mt5_backtest import read_backtest, from_terminal, FRAMES
from mt5_candles import CandleHistoryError
from zoneinfo import ZoneInfo


class BacktestHistory(unittest.TestCase):
    def setUp(self):
        self.api = MagicMock()
        self.api.symbol_info.return_value = SimpleNamespace(name="XAUUSDm", visible=True, currency_profit="USD", trade_contract_size=100)
        self.account = SimpleNamespace(server="test", currency="USD", leverage=100)
        self.request = dict(symbol="XAUUSDm", timeframe="M5", start="2024-06-01T00:00:00Z")
        self.api.symbol_info_tick.return_value = None
        self.api.copy_rates_from.return_value = []
        self.api.copy_rates_from_pos.return_value = []

    def test_exact_spec_and_catalog(self):
        self.api.symbols_get.return_value = [SimpleNamespace(name=x) for x in ["XAUUSDm", "GOLD"]]
        result = read_backtest(self.api, self.request, self.account)
        self.assertEqual(result["spec"]["contractSize"], 100)
        self.assertEqual(result["symbols"], ["GOLD", "XAUUSDm"])
        self.request["symbol"] = "XAUUSD"
        self.assertIsNone(read_backtest(self.api, self.request, self.account)["spec"])

    def test_closed_window(self):
        self.request.update({"from": self.request["start"], "to": "2024-06-01T00:05:00Z"})
        row = dict(time=1717200000, open=100, high=102, low=99, close=101, spread=12, tick_volume=11, real_volume=3)
        self.api.copy_rates_range.return_value = [row, dict(row, time=row["time"]+300)]
        for frame in FRAMES:
            self.request["timeframe"] = frame
            candles = read_backtest(self.api, self.request, self.account)["candles"]
            self.assertEqual(len(candles), 1)
            self.assertEqual((candles[0]["volume"], candles[0]["realVolume"], candles[0]["spreadPoints"]), (11,3,12))
        self.api.order_send.assert_not_called()
        self.api.login.assert_not_called()

    def test_clock(self):
        zone = ZoneInfo("Europe/London")
        with self.assertRaises(CandleHistoryError):
            from_terminal(datetime(2024,10,27,1,30,tzinfo=timezone.utc).timestamp(), zone)
        self.assertEqual(from_terminal(1717200000, zone).hour, 23)


    def test_changed_terminal_account_never_returns_candles(self):
        import mt5_bridge_server as bridge
        session = bridge.TerminalSession()
        terminal = SimpleNamespace(data_path="test")
        self.account.login = 123
        self.request.update(operation="backtest_history", server="test", login="123")
        self.api.terminal_info.return_value = terminal
        with patch.object(bridge, "mt5", self.api), \
             patch.object(bridge, "running_terminal_paths", return_value=["test"]), \
             patch.object(session, "ensure_initialized", return_value=(True, None)), \
             patch.object(session, "replay_terminal_info", return_value=terminal), \
             patch.object(session, "connected_account", side_effect=[self.account, None]):
            result = session.execute(self.request)
        self.assertEqual(result["errorCode"], "MT5_ACCOUNT_NOT_ACTIVE")
        self.assertNotIn("spec", result)
        self.api.order_send.assert_not_called()
        self.api.login.assert_not_called()
