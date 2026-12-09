import unittest
from collections import namedtuple
from unittest.mock import Mock

from mt5_bridge_contract import collect_symbol_infos, reconcile_position_history


Item = namedtuple("Item", ["symbol"])
Symbol = namedtuple(
    "Symbol",
    [
        "name",
        "trade_contract_size",
        "trade_tick_size",
        "trade_tick_value",
        "volume_min",
        "volume_max",
        "volume_step",
        "digits",
        "currency_base",
        "currency_profit",
    ],
)


class FakeMt5:
    def __init__(self):
        self.requested = []

    def symbol_info(self, name):
        self.requested.append(name)
        return Symbol(name, 100, 0.01, 1, 0.01, 100, 0.01, 2, "XAU", "USD")


class BridgeContractTest(unittest.TestCase):
    def test_recovers_absent_positions_without_a_date_window_or_duplicate_deals(self):
        mt5 = Mock()
        deal = Mock(ticket=100)
        order = Mock(ticket=200)
        mt5.history_deals_get.return_value = [deal]
        mt5.history_orders_get.return_value = [order]
        positions = [Mock(identifier=42, ticket=99)]
        deals, orders, ids = reconcile_position_history(mt5, ["42", "43", "43"], positions)
        self.assertEqual(ids, ["43"])
        self.assertEqual(deals, [deal])
        self.assertEqual(orders, [order])
        mt5.history_deals_get.assert_called_once_with(position=43)
        mt5.history_orders_get.assert_called_once_with(position=43)

    def test_broker_error_is_not_treated_as_empty_history(self):
        mt5 = Mock()
        mt5.history_deals_get.return_value = None
        mt5.history_orders_get.return_value = []
        with self.assertRaises(RuntimeError):
            reconcile_position_history(mt5, ["43"], [])

    def test_invalid_position_ids_do_not_query_the_broker(self):
        mt5 = Mock()
        with self.assertRaises(ValueError):
            reconcile_position_history(mt5, ["0"], [])
        mt5.history_deals_get.assert_not_called()

    def test_collects_symbols_from_every_source_and_deduplicates(self):
        mt5 = FakeMt5()
        symbols = collect_symbol_infos(
            mt5,
            [Item("XAUUSD")],
            [Item("EURUSD")],
            [Item("XAUUSD")],
            [Item("")],
        )
        self.assertEqual(mt5.requested, ["EURUSD", "XAUUSD"])
        self.assertEqual([item.name for item in symbols], ["EURUSD", "XAUUSD"])
        self.assertGreater(symbols[1].trade_tick_size, 0)
        self.assertGreater(symbols[1].trade_tick_value, 0)
        self.assertGreater(symbols[1].volume_step, 0)


if __name__ == "__main__":
    unittest.main()
