from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from mt_broker_discovery import (
    cache_directory,
    managed_broker_path,
    prepared_mt4_catalogue,
    prepared_mt5_terminal,
    search_name_allowed,
)


class BrokerCacheTests(unittest.TestCase):
    def test_cache_selects_exact_server_and_keeps_platforms_separate(self):
        with tempfile.TemporaryDirectory() as work, patch.dict("os.environ", {"MT_BROKER_CACHE_DIR": work}):
            mt5 = cache_directory("MT5", "Broker-Live01")
            mt4 = cache_directory("MT4", "Broker-Live01")
            self.assertEqual(mt5, cache_directory("MT5", "broker-live01"))
            self.assertNotEqual(mt5, cache_directory("MT5", "Broker-Live02"))
            self.assertNotEqual(mt5, mt4)
            self.assertIsNone(prepared_mt5_terminal("Broker-Live01"))
            for path in (mt5, mt4):
                (path / "config").mkdir(parents=True)
            (mt5 / "terminal64.exe").touch()
            (mt5 / "config" / "servers.dat").write_bytes(b"broker fixture")
            (mt4 / "config" / "servers.ini").write_bytes(b"broker fixture")
            self.assertEqual(prepared_mt5_terminal("Broker-Live01"), str(mt5 / "terminal64.exe"))
            self.assertEqual(prepared_mt4_catalogue("broker-live01"), mt4 / "config" / "servers.ini")
            self.assertTrue(managed_broker_path(mt5 / "terminal64.exe"))
            self.assertFalse(managed_broker_path(Path(work).parent / "terminal64.exe"))

    def test_lookup_accepts_broker_names_without_treating_addresses_as_searches(self):
        self.assertTrue(search_name_allowed("PepperstoneBS-MT5-Live01"))
        self.assertTrue(search_name_allowed("Example Markets (EU) Live #2"))
        for invalid in ("127.0.0.1", "broker.example:443", "https://broker.example", "Broker\nLive"):
            with self.subTest(invalid=invalid):
                self.assertFalse(search_name_allowed(invalid))
