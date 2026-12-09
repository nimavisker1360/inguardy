from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from mt4_bridge import Mt4Error, read_snapshot, run_mt4_bridge, snapshot_result


class Mt4BridgeTests(unittest.TestCase):
    def test_snapshot_requires_complete_output_and_matching_login_and_server(self):
        record = "account;123;Broker-Demo;Test;Broker;USD;2000;2010;10;15;1995;0;7200"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "snapshot.csv"
            path.write_text(record, encoding="utf-16")
            with self.assertRaisesRegex(ValueError, "Incomplete"):
                read_snapshot(path, "123", "broker-demo")
            path.write_text(record + "\nend\n", encoding="utf-16")
            with self.assertRaises(Mt4Error):
                read_snapshot(path, "999", "broker-demo")
            with self.assertRaises(Mt4Error):
                read_snapshot(path, "123", "different-broker")
            account, rows, offset = read_snapshot(path, "123", "broker-demo")
            self.assertEqual((account["login"], account["equity"], rows, offset), ("123", 2010, [], 7200))

    def test_snapshot_projects_open_positions_and_recovers_tracked_old_closes(self):
        rows = [
            "trade;101;EURUSD;0;1704074400;0;0.5;1.12;1.13;1.11;1.17;10;-1;-2",
            "trade;102;GBPUSD;1;1704074400;1704078000;1;1.2;1.1;1.3;1.0;100;-2;-3",
            "trade;103;GBPUSD;1;1703988000;1703991600;1;1.3;1.2;1.4;1.0;100;-2;-3",
            "trade;104;GBPUSD;1;1703988000;1703991600;1;1.3;1.2;1.4;1.0;100;-2;-3",
        ]
        request = dict(operation="sync", **{"from": "2024-01-01T00:00:00Z"},
                       to="2024-01-02T00:00:00Z", positionIds=["103"])
        result = snapshot_result({"login": "123"}, rows, 7200, request)
        self.assertEqual(result["positions"][0]["time"], 1704067200)
        opening, closing = result["deals"]
        self.assertEqual((opening["ticket"], opening["type"], opening["entry"]), ("102:open", 1, 0))
        self.assertEqual((closing["ticket"], closing["type"], closing["entry"]), ("102:close", 0, 1))
        self.assertEqual(closing["profit"] + closing["commission"] + closing["swap"], 95)
        self.assertEqual(result["reconciliation"]["positionIds"], ["103"])
        self.assertEqual(len(result["reconciliation"]["deals"]), 2)

    def test_newline_in_credentials_never_reaches_terminal(self):
        with patch("mt4_bridge.terminal_source") as source:
            result = run_mt4_bridge(dict(operation="snapshot", server="Broker-Demo",
                                         login="123", password="bad\nExpertsTrades=true"))
        self.assertEqual(result["errorCode"], "MT4_INVALID_CONFIGURATION")
        source.assert_not_called()

    def test_history_page_keeps_tickets_with_the_same_close_time_together(self):
        rows = [
            f"trade;{ticket};EURUSD;0;1704074400;{closed};1;1.1;1.2;1.0;1.3;10;0;0"
            for ticket, closed in [(101, 1704078000), (102, 1704078000), (103, 1704078001)]
        ]
        request = dict(operation="sync", **{"from": "2024-01-01T00:00:00Z"}, to="2024-01-02T00:00:00Z")
        with patch("mt4_bridge.HISTORY_ORDERS_PER_BATCH", 1):
            result = snapshot_result({"login": "123"}, rows, 7200, request)
        self.assertEqual(len(result["deals"]), 4)
        self.assertEqual(result["historyThrough"], "2024-01-01T01:00:00.999+00:00")


if __name__ == "__main__":
    unittest.main()
