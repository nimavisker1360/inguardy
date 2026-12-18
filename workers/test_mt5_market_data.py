import unittest
from types import SimpleNamespace as Struct
from unittest.mock import Mock, patch

import mt5_bridge_server as bridge
from mt5_market_data import book_snapshot, quote_snapshot, read_market_symbol


class Mt5MarketDataTests(unittest.TestCase):
    def setUp(self):
        self.mt5 = Mock(BOOK_TYPE_BUY=2, BOOK_TYPE_SELL=1, RES_E_UNSUPPORTED=-7)

    def test_invalid_quotes_are_absent(self):
        for bid, ask in [(0, 1), (float("nan"), 1), (1.2, 1.1)]:
            self.assertIsNone(quote_snapshot(Struct(bid=bid, ask=ask, last=0, time=1, time_msc=1001)))
        quote = quote_snapshot(Struct(bid=1.2, ask=1.2, last=0, time=1, time_msc=1001))
        self.assertEqual(quote, {"bid": 1.2, "ask": 1.2, "last": None, "sourceTime": 1001})
        shifted = quote_snapshot(Struct(bid=1.2, ask=1.21, last=0, time=7201, time_msc=7201001), 7200)
        self.assertEqual(shifted["sourceTime"], 1001)

    def test_book_is_sorted_and_fractional_quantities_are_aggregated(self):
        rows = [Struct(type=side, price=price, volume=0, volume_dbl=qty) for side, price, qty in [
            (2, 1.02, .2), (1, 1.04, .8), (2, 1.03, .25), (2, 1.03, .5), (4, 1.2, 10),
        ]]
        self.mt5.market_book_get.return_value = rows
        snapshot = book_snapshot(self.mt5, "EURUSD.a")
        self.assertEqual(snapshot["status"], "available")
        self.assertEqual(snapshot["bids"], [{"price": 1.03, "quantity": .75}, {"price": 1.02, "quantity": .2}])
        self.assertEqual(snapshot["asks"], [{"price": 1.04, "quantity": .8}])
        self.mt5.market_book_release.assert_called_once_with("EURUSD.a")

    @patch("mt5_market_data.time.sleep")
    def test_empty_and_failed_books_are_distinct_and_release_subscription(self, _sleep):
        self.mt5.market_book_get.return_value = ()
        self.assertEqual(book_snapshot(self.mt5, "EURUSD")["status"], "empty")
        self.mt5.market_book_release.assert_called_once_with("EURUSD")
        self.mt5.market_book_add.return_value = False
        self.mt5.last_error.return_value = (-1, "temporary")
        self.assertEqual(book_snapshot(self.mt5, "EURUSD")["status"], "subscriptionFailed")
        self.mt5.last_error.return_value = (-7, "unsupported")
        self.assertEqual(book_snapshot(self.mt5, "EURUSD")["status"], "unsupported")
        self.assertEqual(self.mt5.market_book_release.call_count, 1)

    def test_only_exact_visible_symbols_are_collected(self):
        self.mt5.symbol_info.return_value = Struct(name="EURUSD.a", visible=True)
        self.assertIsNone(read_market_symbol(self.mt5, "EURUSD"))
        self.mt5.symbol_info.return_value.visible = False
        self.assertIsNone(read_market_symbol(self.mt5, "EURUSD.a"))
        self.mt5.market_book_add.assert_not_called()

    def test_market_request_checks_identity_before_and_after_read(self):
        session = bridge.TerminalSession()
        terminal = Struct(data_path="example", connected=True)
        with (patch.object(bridge, "mt5", self.mt5), patch.object(bridge, "running_terminal_paths", return_value=["terminal"]),
              patch.object(session, "ensure_initialized", return_value=(True, False)),
              patch.object(session, "replay_terminal_info", return_value=terminal),
              patch.object(session, "connected_account", side_effect=[Struct(login=123, server="Broker"), None]),
              patch.object(bridge, "read_market_symbol", return_value={"quote": "fixture"})):
            self.mt5.terminal_info.return_value = terminal
            result = session.execute({"operation": "market_data", "login": "123", "server": "Broker", "symbol": "EURUSD"})
            self.assertEqual(result["errorCode"], "MT5_ACCOUNT_NOT_ACTIVE")
        self.mt5.login.assert_not_called()


if __name__ == "__main__":
    unittest.main()
