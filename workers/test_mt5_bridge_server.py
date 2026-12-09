import unittest
from collections import namedtuple
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import MagicMock, Mock, patch

import mt_broker_discovery as discovery
import mt5_bridge_server as bridge


class BrokerDiscoveryTests(unittest.TestCase):
    def test_retries_when_the_native_chooser_does_not_open(self):
        with TemporaryDirectory() as location:
            directory = Path(location)
            source = directory / "terminal64.exe"
            source.touch()
            choose = MagicMock()
            failed, ready = Mock(), Mock()
            choose.return_value.__enter__.side_effect = [failed, ready]
            failed.open.return_value = None
            ready.open.return_value = {1: 2}
            ready.verify_mt5.return_value = True
            with patch.object(discovery, "BrokerChooser", choose):
                catalogue = discovery.find_catalogue(directory, source, directory / "terminal.lic", "MT5", "Broker-Real")
            self.assertEqual(catalogue, directory / "1" / "config" / "servers.dat")
            self.assertEqual(choose.call_count, 2)
            failed.verify_mt5.assert_not_called()
            ready.verify_mt5.assert_called_once()


class TerminalSessionTests(unittest.TestCase):
    def setUp(self):
        self.terminal_path = bridge.normalized_windows_path(r"C:\Program Files\MetaTrader 5\terminal64.exe")
        discovery = patch.object(bridge, "running_terminal_paths", return_value=[self.terminal_path])
        discovery.start()
        self.addCleanup(discovery.stop)

    def test_changed_broker_uses_the_only_open_terminal(self):
        session = bridge.TerminalSession()
        broker_path = r"C:\Program Files\Prop MT5\terminal64.exe"
        with patch.object(bridge, "running_terminal_paths", return_value=[broker_path]):
            selected, error = session.select_terminal(self.terminal_path, 123, "secret", "Prop-Real")
        self.assertEqual(selected, broker_path)
        self.assertIsNone(error)

    def test_multiple_terminals_choose_matching_account_without_logging_in(self):
        session = bridge.TerminalSession()
        broker_path = r"C:\Program Files\Prop MT5\terminal64.exe"
        fake_mt5 = Mock()
        with (
            patch.object(bridge, "running_terminal_paths", return_value=[self.terminal_path, broker_path]),
            patch.object(session, "ensure_initialized", return_value=(True, False)),
            patch.object(session, "connected_account", side_effect=[None, Mock()]),
            patch.object(bridge, "mt5", fake_mt5),
        ):
            selected, error = session.select_terminal(self.terminal_path, 123, "secret", "Prop-Real")
        self.assertEqual(selected, broker_path)
        self.assertIsNone(error)
        fake_mt5.login.assert_not_called()

    def test_open_desktop_account_is_preferred_to_open_dedicated_terminal(self):
        sync_path = r"C:\Inguardy\MT5 Sync\terminal64.exe"
        session = bridge.TerminalSession(sync_terminal_path=sync_path)

        for desktop_account, expected_terminal in [(Mock(), self.terminal_path), (None, sync_path)]:
            with (
                self.subTest(desktop_matches=desktop_account is not None),
                patch.object(
                    bridge, "running_terminal_paths",
                    return_value=[bridge.normalized_windows_path(sync_path), self.terminal_path],
                ),
                patch.object(session, "ensure_initialized", return_value=(True, False)) as initialize,
                patch.object(session, "connected_account", return_value=desktop_account),
            ):
                selected, error = session.select_terminal("", 123, "secret", "Broker-Server")
                self.assertEqual(selected, expected_terminal)
                self.assertIsNone(error)
                initialize.assert_called_once_with(self.terminal_path, timeout=3000)

    def test_ambiguous_terminals_do_not_guess_an_account(self):
        session = bridge.TerminalSession()
        with (
            patch.object(bridge, "running_terminal_paths", return_value=["a", "b"]),
            patch.object(session, "ensure_initialized", return_value=(True, False)),
            patch.object(session, "replay_terminal_info", return_value=Mock()),
            patch.object(session, "connected_account", return_value=None),
        ):
            selected, error = session.select_terminal(self.terminal_path, 123, "secret", "Prop-Real")
        self.assertIsNone(selected)
        self.assertEqual(error["errorCode"], "MT5_TERMINAL_AMBIGUOUS")

    def test_no_open_terminals_does_not_attempt_initialization(self):
        session = bridge.TerminalSession()
        with (
            patch.object(bridge, "running_terminal_paths", return_value=[]),
            patch.object(session, "ensure_initialized") as initialize,
        ):
            selected, error = session.select_terminal(self.terminal_path, 123, "secret", "Prop-Real")
        self.assertIsNone(selected)
        self.assertEqual(error["errorCode"], "MT5_TERMINAL_CLOSED")
        initialize.assert_not_called()

    def test_replay_ignores_the_managed_terminal_and_never_initializes_it(self):
        path = r"C:\Inguardy\MT5 Sync\terminal64.exe"
        session = bridge.TerminalSession(sync_terminal_path=path)
        with (
            patch.object(bridge, "running_terminal_paths", return_value=[bridge.normalized_windows_path(path)]),
            patch.object(session, "ensure_initialized") as initialize,
        ):
            self.assertEqual(session.open_replay_accounts(), {"ok": True, "accounts": []})
            self.assertEqual(session.replay_candles({}, 123, "Broker")["errorCode"], "MT5_TERMINAL_CLOSED")
            initialize.assert_not_called()

    def test_direct_credentials_can_start_an_installed_managed_terminal(self):
        sync_path = r"C:\Inguardy\MT5 Sync\terminal64.exe"
        session = bridge.TerminalSession(sync_terminal_path=sync_path)
        credentials = {"login": 123, "password": "main", "server": "Broker"}
        fake_mt5 = Mock()
        directory = bridge.os.path.dirname(session.sync_terminal_path)
        terminal_info = namedtuple("TerminalInfo", "path data_path connected")
        account_info = namedtuple("AccountInfo", "login server")
        fake_mt5.terminal_info.return_value = terminal_info(directory, directory, True)
        fake_mt5.account_info.return_value = account_info(123, "Broker")
        fake_mt5.initialize.return_value = True
        fake_mt5.login.return_value = True
        fake_mt5.positions_get.return_value = []
        fake_mt5.orders_get.return_value = []
        with (
            patch.object(bridge, "running_terminal_paths", return_value=[]),
            patch.object(bridge.os.path, "isfile", return_value=True),
            patch.object(bridge, "mt5", fake_mt5),
        ):
            result = session.execute({"operation": "snapshot", **credentials})
        self.assertTrue(result["ok"])
        fake_mt5.initialize.assert_called_once_with(session.sync_terminal_path, timeout=30000, portable=True, **credentials)
        fake_mt5.login.assert_called_once_with(123, password="main", server="Broker", timeout=45000)

    def test_background_operations_do_not_open_a_closed_managed_terminal(self):
        session = bridge.TerminalSession(sync_terminal_path=self.terminal_path)
        fake_mt5 = Mock()
        with (
            patch.object(bridge, "running_terminal_paths", return_value=[]),
            patch.object(bridge.os.path, "isfile", return_value=True),
            patch.object(bridge, "mt5", fake_mt5),
        ):
            for operation in ("sync", "chart"):
                with self.subTest(operation=operation):
                    result = session.execute({
                        "operation": operation, "login": "123", "password": "main", "server": "Broker",
                    })
                    self.assertEqual(result["errorCode"], "MT5_TERMINAL_CLOSED")
        fake_mt5.initialize.assert_not_called()
        fake_mt5.login.assert_not_called()

    def test_sync_does_not_reopen_a_managed_terminal_closed_after_selection(self):
        session = bridge.TerminalSession(sync_terminal_path=self.terminal_path)
        fake_mt5 = Mock()
        with (
            patch.object(session, "select_terminal", return_value=(session.sync_terminal_path, None)),
            patch.object(bridge, "terminal_process_is_running", return_value=False),
            patch.object(bridge, "mt5", fake_mt5),
        ):
            result = session.execute({
                "operation": "sync", "login": "123", "password": "main", "server": "Broker",
            })
        self.assertEqual(result["errorCode"], "MT5_TERMINAL_CLOSED")
        fake_mt5.initialize.assert_not_called()
        fake_mt5.login.assert_not_called()

    def test_replay_never_logs_into_a_different_desktop_account(self):
        session = bridge.TerminalSession()
        with (
            patch.object(session, "ensure_initialized", return_value=(True, False)),
            patch.object(session, "connected_account", return_value=None),
            patch.object(bridge, "mt5") as mt5,
        ):
            self.assertEqual(session.replay_candles({}, 123, "Broker")["errorCode"], "MT5_ACCOUNT_NOT_ACTIVE")
            mt5.login.assert_not_called()

    def test_broker_specific_terminal_is_selected_without_replacing_the_default(self):
        default = self.terminal_path
        broker_path = bridge.normalized_windows_path(r"C:\Inguardy\Pepperstone\terminal64.exe")
        session = bridge.TerminalSession(
            sync_terminal_path=default,
            broker_terminal_paths={"pepperstonebs-mt5-live01": broker_path},
        )
        with (
            patch.object(bridge, "running_terminal_paths", return_value=[default]),
            patch.object(bridge.os.path, "isfile", return_value=True),
        ):
            for server, expected in [("PepperstoneBS-MT5-Live01", broker_path), ("Another-Demo", default)]:
                with self.subTest(server=server):
                    selected, error = session.select_terminal(
                        "", 123, "main", server, allow_launch=True, prefer_managed=True,
                    )
                    self.assertIsNone(error)
                    self.assertEqual(selected, expected)
            paused = session.execute({
                "operation": "sync", "login": "123", "password": "main", "server": "PepperstoneBS-MT5-Live01",
            })
            self.assertEqual(paused["errorCode"], "MT5_TERMINAL_CLOSED")
        with patch.object(bridge, "running_terminal_paths", return_value=[default, broker_path]):
            self.assertEqual(session.replay_terminals(), [])

    def test_closed_terminal_is_never_initialized_or_launched(self):
        session = bridge.TerminalSession()
        session.initialized = True
        session.terminal_path = self.terminal_path
        fake_mt5 = Mock()

        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(bridge, "terminal_process_is_running", return_value=False),
        ):
            initialized, _ = session.ensure_initialized(self.terminal_path)

        self.assertFalse(initialized)
        self.assertFalse(session.initialized)
        fake_mt5.shutdown.assert_called_once_with()
        fake_mt5.initialize.assert_not_called()

    def test_running_terminal_can_be_attached(self):
        session = bridge.TerminalSession()
        fake_mt5 = Mock()
        fake_mt5.initialize.return_value = True

        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(bridge, "terminal_process_is_running", return_value=True),
        ):
            initialized, _ = session.ensure_initialized(self.terminal_path)

        self.assertTrue(initialized)
        self.assertTrue(session.initialized)
        fake_mt5.initialize.assert_called_once_with(self.terminal_path, timeout=30000)

    def test_stale_ipc_session_reattaches_to_running_terminal(self):
        session = bridge.TerminalSession()
        session.initialized = True
        session.terminal_path = self.terminal_path
        fake_mt5 = Mock()
        fake_mt5.terminal_info.return_value = None
        fake_mt5.initialize.return_value = True

        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(bridge, "terminal_process_is_running", return_value=True),
        ):
            initialized, _ = session.ensure_initialized(self.terminal_path)

        self.assertTrue(initialized)
        fake_mt5.shutdown.assert_called_once_with()
        fake_mt5.initialize.assert_called_once_with(self.terminal_path, timeout=30000)
        fake_mt5.login.assert_not_called()

    def test_failed_ipc_reattachment_clears_initialized_state(self):
        session = bridge.TerminalSession()
        session.initialized = True
        session.terminal_path = self.terminal_path
        fake_mt5 = Mock()
        fake_mt5.terminal_info.return_value = None
        fake_mt5.initialize.return_value = False

        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(bridge, "terminal_process_is_running", return_value=True),
        ):
            initialized, _ = session.ensure_initialized(self.terminal_path)

        self.assertFalse(initialized)
        self.assertFalse(session.initialized)
        fake_mt5.shutdown.assert_called_once_with()
        fake_mt5.login.assert_not_called()

    def test_broker_disconnect_keeps_healthy_ipc_session(self):
        session = bridge.TerminalSession()
        session.initialized = True
        session.terminal_path = self.terminal_path
        fake_mt5 = Mock()
        fake_mt5.terminal_info.return_value = Mock(connected=False)

        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(bridge, "terminal_process_is_running", return_value=True),
        ):
            initialized, _ = session.ensure_initialized(self.terminal_path)

        self.assertTrue(initialized)
        fake_mt5.shutdown.assert_not_called()
        fake_mt5.initialize.assert_not_called()
        fake_mt5.login.assert_not_called()

    def test_failed_login_does_not_restart_terminal(self):
        session = bridge.TerminalSession()
        fake_mt5 = Mock()
        fake_mt5.login.return_value = False
        fake_mt5.last_error.return_value = (-6, "Terminal: Authorization failed")

        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(session, "connected_account", return_value=Mock()),
            patch.object(session, "wait_for_connection", return_value=None),
        ):
            account = session.authorize(
                123,
                "secret",
                "Broker-Server",
                verify_password=True,
            )

        self.assertIsNone(account)
        self.assertEqual(session.last_login_error, (-6, "Terminal: Authorization failed"))
        fake_mt5.login.assert_called_once_with(
            123,
            password="secret",
            server="Broker-Server",
            timeout=45000,
        )

    def test_snapshot_forces_password_validation_for_an_already_connected_account(self):
        session = bridge.TerminalSession()
        fake_mt5 = Mock()
        connected = Mock()
        fake_mt5.login.return_value = True

        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(session, "connected_account", return_value=connected),
            patch.object(session, "wait_for_connection", return_value=connected),
        ):
            account = session.authorize(
                123,
                "secret",
                "Broker-Server",
                verify_password=True,
            )

        self.assertIs(account, connected)
        fake_mt5.login.assert_called_once_with(
            123,
            password="secret",
            server="Broker-Server",
            timeout=45000,
        )

    def test_snapshot_distinguishes_login_timeout_from_credentials_rejection(self):
        session = bridge.TerminalSession(sync_terminal_path=self.terminal_path)

        with (
            patch.object(session, "ensure_initialized", return_value=(True, False)),
            patch.object(session, "connected_account", return_value=None),
            patch.object(bridge.mt5, "login", return_value=False) as login,
            patch.object(bridge.mt5, "last_error") as last_error,
        ):
            session.terminal_path = session.sync_terminal_path
            for native_error, expected_code in [
                ((bridge.mt5.RES_E_INTERNAL_FAIL_TIMEOUT, "IPC timeout"), "MT5_TIMEOUT"),
                ((bridge.mt5.RES_E_AUTH_FAILED, "Authorization failed"), "MT5_AUTH_FAILED"),
                ((bridge.mt5.RES_E_FAIL, "Call failed"), "MT5_NOT_CONNECTED"),
            ]:
                with self.subTest(native_error=native_error):
                    last_error.return_value = native_error
                    result = session.execute({
                        "operation": "snapshot", "login": "123", "password": "secret", "server": "Broker-Server",
                    })

                    self.assertEqual(result["errorCode"], expected_code)
                    self.assertNotIn("secret", result["error"])
                    login.assert_called_with(123, password="secret", server="Broker-Server", timeout=45000)

    def test_background_sync_never_switches_the_active_terminal_account(self):
        session = bridge.TerminalSession()
        fake_mt5 = Mock()

        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(session, "connected_account", return_value=None),
        ):
            account = session.authorize(
                123,
                "secret",
                "Broker-Server",
            )

        self.assertIsNone(account)
        fake_mt5.login.assert_not_called()

    def test_dedicated_terminal_cannot_attach_to_the_desktop_data_directory(self):
        path = bridge.normalized_windows_path(self.terminal_path)
        session = bridge.TerminalSession(sync_terminal_path=path)
        fake_mt5 = Mock()
        fake_mt5.terminal_info.return_value = Mock(path=bridge.os.path.dirname(path), data_path="elsewhere")

        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(bridge, "terminal_process_is_running", return_value=True),
        ):
            self.assertEqual(session.ensure_initialized(path), (False, False))

        fake_mt5.initialize.assert_called_once_with(path, timeout=30000, portable=True)
        fake_mt5.shutdown.assert_called_once_with()
        fake_mt5.login.assert_not_called()

    def test_dedicated_terminal_syncs_three_accounts_in_turn(self):
        path = bridge.normalized_windows_path(r"C:\Inguardy\MT5 Sync\terminal64.exe")
        directory = bridge.os.path.dirname(path)
        session = bridge.TerminalSession(sync_terminal_path=path)
        account_type = namedtuple("Account", "login server")
        terminal_type = namedtuple("Terminal", "connected path data_path")
        position_type = namedtuple("Position", "ticket")
        active = account_type(100, "First")
        fake_mt5 = Mock()
        fake_mt5.terminal_info.return_value = terminal_type(True, directory, directory)
        fake_mt5.account_info.side_effect = lambda: active
        fake_mt5.positions_get.side_effect = lambda: [position_type(active.login)]
        fake_mt5.orders_get.return_value = []
        fake_mt5.history_deals_get.return_value = []
        fake_mt5.history_orders_get.return_value = []

        def login(number, password, server, timeout):
            nonlocal active
            active = account_type(number, server)
            return True

        fake_mt5.login.side_effect = login
        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(bridge, "running_terminal_paths", return_value=[path]),
            patch.object(bridge, "collect_symbol_infos", return_value=[]),
            patch.object(bridge, "reconcile_position_history", return_value=([], [], [])),
        ):
            for number, server in [(100, "First"), (200, "Second"), (300, "Third"), (100, "First")]:
                result = session.execute({
                    "operation": "sync",
                    "login": str(number),
                    "server": server,
                    "password": "secret",
                    "from": "2026-01-01T00:00:00Z",
                    "to": "2026-01-02T00:00:00Z",
                })
                self.assertEqual(result["account"], {"login": str(number), "server": server})
                self.assertEqual(result["positions"], [{"ticket": str(number)}])

        fake_mt5.initialize.assert_called_once_with(path, timeout=30000, portable=True)
        self.assertEqual([call.args[0] for call in fake_mt5.login.call_args_list], [200, 300, 100])
        self.assertTrue(all(call.kwargs["timeout"] == 15000 for call in fake_mt5.login.call_args_list))

    def test_closed_dedicated_terminal_stays_closed_for_all_operations(self):
        path = bridge.os.path.abspath(r"C:\Inguardy\MT5 Sync\terminal64.exe")
        session = bridge.TerminalSession(sync_terminal_path=path)
        session.initialized = True
        session.terminal_path = path
        fake_mt5 = Mock()
        details = {"login": "123", "password": "secret", "server": "Broker-Server"}

        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(bridge, "running_terminal_paths", return_value=[]),
        ):
            for operation in ("sync", "chart", "snapshot"):
                with self.subTest(operation=operation):
                    result = session.execute({"operation": operation, **details})
                    self.assertEqual(result["errorCode"], "MT5_TERMINAL_CLOSED")

        self.assertFalse(session.initialized)
        fake_mt5.shutdown.assert_called_once_with()
        fake_mt5.initialize.assert_not_called()
        fake_mt5.login.assert_not_called()

    def test_background_sync_resumes_when_the_desktop_terminal_is_opened_manually(self):
        path = self.terminal_path
        directory = bridge.os.path.dirname(path)
        session = bridge.TerminalSession(sync_terminal_path=r"C:\Inguardy\MT5 Sync\terminal64.exe")
        session.initialized = True
        session.terminal_path = path
        account = namedtuple("Account", "login server")(123, "Broker-Server")
        terminal = namedtuple("Terminal", "connected path data_path")(True, directory, directory)
        fake_mt5 = Mock()
        fake_mt5.account_info.return_value = account
        fake_mt5.terminal_info.return_value = terminal
        fake_mt5.positions_get.return_value = []
        fake_mt5.orders_get.return_value = []
        fake_mt5.history_deals_get.return_value = [namedtuple("Deal", "ticket")(456)]
        fake_mt5.history_orders_get.return_value = []
        fake_mt5.initialize.return_value = True
        request = {
            "operation": "sync",
            "login": "123",
            "password": "secret",
            "server": "Broker-Server",
            "from": "2026-01-01T00:00:00Z",
            "to": "2026-01-02T00:00:00Z",
        }

        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(bridge, "running_terminal_paths", return_value=[]) as running,
            patch.object(bridge, "collect_symbol_infos", return_value=[]),
            patch.object(bridge, "reconcile_position_history", return_value=([], [], [])),
        ):
            self.assertEqual(session.execute(request)["errorCode"], "MT5_TERMINAL_CLOSED")
            fake_mt5.initialize.assert_not_called()
            running.return_value = [path]
            result = session.execute(request)

        self.assertTrue(result["ok"])
        self.assertEqual(result["account"], {"login": "123", "server": "Broker-Server"})
        self.assertEqual(result["deals"], [{"ticket": "456"}])
        fake_mt5.shutdown.assert_called_once_with()
        fake_mt5.initialize.assert_called_once_with(path, timeout=30000)
        fake_mt5.login.assert_not_called()

    def test_running_dedicated_terminal_reports_snapshot_authentication_failure(self):
        session = bridge.TerminalSession(sync_terminal_path=self.terminal_path)
        fake_mt5 = Mock()
        fake_mt5.initialize.return_value = False
        fake_mt5.RES_E_AUTH_FAILED = -6
        fake_mt5.last_error.return_value = (-6, "Authorization failed")

        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(bridge, "terminal_process_is_running", return_value=True),
        ):
            result = session.execute({
                "operation": "snapshot", "login": "123", "password": "secret", "server": "Broker-Server"
            })

        self.assertEqual(result["errorCode"], "MT5_AUTH_FAILED")

    def test_snapshot_refuses_to_replace_another_active_account(self):
        session = bridge.TerminalSession()
        fake_mt5 = Mock()
        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(session, "ensure_initialized", return_value=(True, False)),
            patch.object(session, "connected_account", return_value=None),
        ):
            result = session.execute({
                "operation": "snapshot",
                "terminalPath": self.terminal_path,
                "login": "123",
                "password": "secret",
                "server": "Broker-Server",
            })

        self.assertEqual(result["errorCode"], "MT5_ACCOUNT_NOT_ACTIVE")
        fake_mt5.login.assert_not_called()

    def test_sync_reports_inactive_account_without_switching_accounts(self):
        session = bridge.TerminalSession(sync_terminal_path=r"C:\Inguardy\MT5 Sync\terminal64.exe")
        active_account = Mock(login=999)
        fake_mt5 = Mock()
        fake_mt5.account_info.return_value = active_account
        fake_mt5.last_error.return_value = (1, "Success")

        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(session, "ensure_initialized", return_value=(True, False)),
            patch.object(session, "connected_account", return_value=None),
        ):
            result = session.execute(
                {
                    "operation": "sync",
                    "terminalPath": self.terminal_path,
                    "login": "123",
                    "password": "secret",
                    "server": "Broker-Server",
                    "from": "2026-01-01T00:00:00Z",
                    "to": "2026-01-02T00:00:00Z",
                }
            )

        self.assertFalse(result["ok"])
        self.assertEqual(result["errorCode"], "MT5_ACCOUNT_NOT_ACTIVE")
        fake_mt5.login.assert_not_called()

    def test_execute_reports_manual_start_requirement_when_closed(self):
        session = bridge.TerminalSession()
        fake_mt5 = Mock()

        with (
            patch.object(bridge, "mt5", fake_mt5),
            patch.object(bridge, "terminal_process_is_running", return_value=False),
        ):
            result = session.execute(
                {
                    "terminalPath": self.terminal_path,
                    "login": "123",
                    "password": "secret",
                    "server": "Broker-Server",
                }
            )

        self.assertFalse(result["ok"])
        self.assertEqual(result["errorCode"], "MT5_TERMINAL_CLOSED")
        fake_mt5.initialize.assert_not_called()


if __name__ == "__main__":
    unittest.main()
