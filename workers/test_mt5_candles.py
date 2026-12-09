import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import Mock, patch

from mt5_candles import read_mt5_candles
from mt5_chart import TIMEFRAMES


class CandleModeTests(unittest.TestCase):
    def test_live_includes_open_candle_while_historical_replay_excludes_it(self):
        mt5 = Mock()
        mt5.symbol_info.return_value = SimpleNamespace(name="XAUUSD")
        closed = datetime(2026, 1, 5, 13, 0, tzinfo=timezone.utc)
        forming = datetime(2026, 1, 5, 13, 15, tzinfo=timezone.utc)
        rates = [
            {"time": int(date.timestamp()), "open": 2500, "high": 2502, "low": 2498, "close": 2501, "tick_volume": 20}
            for date in (closed, forming)
        ]
        mt5.copy_rates_from.return_value = mt5.copy_rates_from_pos.return_value = rates
        request = {"symbol": "XAUUSD", "timeframe": "M15", "bars": 400, "to": "2026-01-05T13:20:00Z"}
        with patch.dict("os.environ", {"MT5_TIME_OFFSET_HOURS": "0"}):
            self.assertEqual(len(read_mt5_candles(mt5, {**request, "live": True})), 2)
            mt5.copy_rates_from_pos.assert_called_once_with("XAUUSD", TIMEFRAMES["M15"][0], 0, 400)
            historical = read_mt5_candles(mt5, request)
            self.assertEqual([candle["time"] for candle in historical], ["2026-01-05T13:00:00Z"])
