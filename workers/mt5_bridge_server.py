import ctypes
import hashlib
import hmac
import json
import os
import threading
import time
from ctypes import wintypes
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import MetaTrader5 as mt5
from mt5_chart import render_mt5_chart
from mt5_backtest import read_backtest
from mt5_candles import CandleHistoryError, read_mt5_candles
from mt5_bridge_contract import collect_symbol_infos, reconcile_position_history
from mt5_market_data import VERSION as MARKET_DATA_VERSION, SESSION_ID as MARKET_SESSION_ID, read_market_symbol, visible_symbols
from mt4_bridge import Mt4Error, run_mt4_bridge, terminal_source
from mt_broker_discovery import BrokerDiscoveryError, managed_broker_path, prepare_broker, prepared_mt5_terminal


ID_FIELDS = {"ticket", "order", "position_id", "position_by_id", "identifier", "magic", "login"}
HOST = "127.0.0.1"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_local_env():
    path = os.path.join(ROOT, ".env")
    if not os.path.exists(path):
        return
    with open(path, "r", encoding="utf-8-sig") as env_file:
        for raw_line in env_file:
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            name, value = line.split("=", 1)
            os.environ.setdefault(name.strip(), value.strip())


load_local_env()
PORT = int(os.environ.get("MT5_BRIDGE_PORT", "8765"))
BRIDGE_SECRET = os.environ.get("MT5_BRIDGE_SECRET", "")
SYNC_TERMINAL_PATH = os.environ.get("MT5_SYNC_TERMINAL_PATH", "").strip()
MT5_TIME_OFFSET_HOURS = float(os.environ.get("MT5_TIME_OFFSET_HOURS", "0"))
MT5_TIME_OFFSET_SECONDS = int(MT5_TIME_OFFSET_HOURS * 60 * 60)


def market_clock_offsets():
    try:
        values = json.loads(os.environ.get("MT5_MARKET_CLOCK_OFFSETS", "{}"))
    except ValueError:
        return {}
    if not isinstance(values, dict):
        return {}
    return {name.casefold(): minutes * 60 for name, minutes in values.items()
            if name and type(minutes) is int and -14 * 60 <= minutes <= 14 * 60}


MARKET_CLOCK_OFFSETS = market_clock_offsets()
SECOND_TIME_FIELDS = {
    "time",
    "time_update",
    "time_setup",
    "time_done",
    "time_expiration",
}
MILLISECOND_TIME_FIELDS = {
    "time_msc",
    "time_update_msc",
    "time_setup_msc",
    "time_done_msc",
}


def serialize_tuple(value):
    if value is None:
        return None
    serialized = {}
    for key, item in value._asdict().items():
        if key in ID_FIELDS:
            serialized[key] = str(item)
        elif key in SECOND_TIME_FIELDS and isinstance(item, (int, float)) and item:
            serialized[key] = item - MT5_TIME_OFFSET_SECONDS
        elif key in MILLISECOND_TIME_FIELDS and isinstance(item, (int, float)) and item:
            serialized[key] = item - MT5_TIME_OFFSET_SECONDS * 1000
        elif isinstance(item, datetime):
            serialized[key] = item.astimezone(timezone.utc).isoformat()
        else:
            serialized[key] = item
    return serialized


def parse_datetime(value):
    if not value:
        return None
    parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def to_mt5_server_time(value):
    return value + timedelta(hours=MT5_TIME_OFFSET_HOURS) if value else None


def failure(code, message):
    return {"ok": False, "errorCode": code, "error": message}


TH32CS_SNAPPROCESS = 0x00000002
PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value


class PROCESSENTRY32W(ctypes.Structure):
    _fields_ = [
        ("dwSize", wintypes.DWORD),
        ("cntUsage", wintypes.DWORD),
        ("th32ProcessID", wintypes.DWORD),
        ("th32DefaultHeapID", ctypes.c_size_t),
        ("th32ModuleID", wintypes.DWORD),
        ("cntThreads", wintypes.DWORD),
        ("th32ParentProcessID", wintypes.DWORD),
        ("pcPriClassBase", wintypes.LONG),
        ("dwFlags", wintypes.DWORD),
        ("szExeFile", wintypes.WCHAR * 260),
    ]


def normalized_windows_path(path):
    return os.path.normcase(os.path.abspath(path))


def running_terminal_paths():
    """Discover open MT5 installations without launching any terminal."""
    if os.name != "nt":
        return []

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateToolhelp32Snapshot.argtypes = [wintypes.DWORD, wintypes.DWORD]
    kernel32.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    kernel32.Process32FirstW.argtypes = [wintypes.HANDLE, ctypes.POINTER(PROCESSENTRY32W)]
    kernel32.Process32FirstW.restype = wintypes.BOOL
    kernel32.Process32NextW.argtypes = [wintypes.HANDLE, ctypes.POINTER(PROCESSENTRY32W)]
    kernel32.Process32NextW.restype = wintypes.BOOL
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
    kernel32.QueryFullProcessImageNameW.restype = wintypes.BOOL
    kernel32.GetProcessTimes.argtypes = [wintypes.HANDLE] + [ctypes.POINTER(wintypes.FILETIME)] * 4
    kernel32.GetProcessTimes.restype = wintypes.BOOL
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.CloseHandle.restype = wintypes.BOOL

    paths = {}
    snapshot = kernel32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
    if snapshot == INVALID_HANDLE_VALUE:
        return []

    try:
        entry = PROCESSENTRY32W()
        entry.dwSize = ctypes.sizeof(PROCESSENTRY32W)
        has_process = bool(kernel32.Process32FirstW(snapshot, ctypes.byref(entry)))
        while has_process:
            if entry.szExeFile.casefold() == "terminal64.exe":
                process = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, entry.th32ProcessID)
                if process:
                    try:
                        size = wintypes.DWORD(32768)
                        buffer = ctypes.create_unicode_buffer(size.value)
                        if kernel32.QueryFullProcessImageNameW(process, 0, buffer, ctypes.byref(size)):
                            executable = normalized_windows_path(buffer.value)
                            if os.path.basename(os.path.dirname(executable)) != "liveupdate":
                                timestamps = [wintypes.FILETIME() for _ in range(4)]
                                if kernel32.GetProcessTimes(process, *(ctypes.byref(value) for value in timestamps)):
                                    created = timestamps[0].dwHighDateTime << 32 | timestamps[0].dwLowDateTime
                                else:
                                    created = 0
                                paths[executable] = max(created, paths.get(executable, 0))
                    finally:
                        kernel32.CloseHandle(process)
            has_process = bool(kernel32.Process32NextW(snapshot, ctypes.byref(entry)))
    finally:
        kernel32.CloseHandle(snapshot)

    return sorted(paths, key=lambda path: (-paths[path], path))


def terminal_process_is_running(terminal_path):
    # initialize() can launch MT5, so always check the process before attaching.
    return bool(terminal_path) and normalized_windows_path(terminal_path) in running_terminal_paths()


def broker_sync_terminals():
    try:
        paths = json.loads(os.environ.get("MT5_SYNC_BROKER_TERMINALS") or "{}")
    except ValueError:
        return {}
    if not isinstance(paths, dict):
        return {}
    return {
        server.strip().casefold(): os.path.abspath(path)
        for server, path in paths.items()
        if server.strip() and isinstance(path, str) and os.path.isabs(path)
    }


class TerminalSession:
    def __init__(self, sync_terminal_path=None, broker_terminal_paths=None):
        self.sync_terminal_path = os.path.abspath(sync_terminal_path) if sync_terminal_path else None
        self.broker_terminal_paths = broker_terminal_paths or {}
        self.managed_terminal_paths = {
            normalized_windows_path(path)
            for path in (self.sync_terminal_path, *self.broker_terminal_paths.values())
            if path
        }
        self.initialized = False
        self.terminal_path = None
        self.last_initialize_error = None
        self.last_login_error = None

    def broker_terminal(self, server):
        configured = self.broker_terminal_paths.get(server.casefold())
        return configured if configured and os.path.isfile(configured) else prepared_mt5_terminal(server)

    def is_managed_terminal(self, path):
        return bool(path) and (normalized_windows_path(path) in self.managed_terminal_paths or managed_broker_path(path))

    def replay_terminals(self):
        return [path for path in running_terminal_paths() if not self.is_managed_terminal(path)]

    def replay_terminal_info(self, path):
        terminal = mt5.terminal_info()
        if (terminal is not None and terminal.connected
            and normalized_windows_path(terminal.path) == normalized_windows_path(os.path.dirname(path))
            and terminal_process_is_running(path)):
            return terminal
        return None

    def open_replay_accounts(self):
        accounts = []
        for path in self.replay_terminals():
            initialized, _ = self.ensure_initialized(path, timeout=2500)
            if not initialized:
                continue
            terminal, account = self.replay_terminal_info(path), mt5.account_info()
            if terminal is not None and account is not None:
                accounts.append({"login": str(account.login), "server": str(account.server)})
        return {"ok": True, "accounts": accounts}

    def replay_candles(self, request, numeric_login, server):
        paths = self.replay_terminals()
        if not paths:
            return failure("MT5_TERMINAL_CLOSED", "Open MetaTrader 5 manually to load Market Replay.")
        for path in paths:
            initialized, _ = self.ensure_initialized(path, timeout=3500)
            account = self.connected_account(numeric_login, server) if initialized and self.replay_terminal_info(path) else None
            if account is None:
                continue
            try:
                candles = read_mt5_candles(mt5, request)
            except CandleHistoryError as error:
                return failure(error.code, str(error))
            terminal = self.replay_terminal_info(path)
            if terminal is None or self.connected_account(numeric_login, server) is None:
                break
            return {
                "ok": True, "account": serialize_tuple(account), "terminal": serialize_tuple(terminal),
                "positions": [], "orders": [], "deals": [], "historyOrders": [], "symbols": [], "candles": candles,
            }
        return failure("MT5_ACCOUNT_NOT_ACTIVE", "The selected account is not active in an open MetaTrader 5 terminal.")

    def select_terminal(self, configured_path, numeric_login, password, server, *, allow_launch=False, prefer_managed=False):
        paths = running_terminal_paths()
        managed_terminal = self.broker_terminal(server) or self.sync_terminal_path
        sync_path = normalized_windows_path(managed_terminal) if managed_terminal else None
        managed_available = sync_path in paths or (allow_launch and sync_path and os.path.isfile(sync_path))
        desktop_paths = [path for path in paths if not self.is_managed_terminal(path)]
        other_managed = [path for path in paths if path != sync_path and self.is_managed_terminal(path)]
        if managed_available and prefer_managed:
            return managed_terminal, None
        if len(desktop_paths) == 1 and not managed_available and not other_managed:
            return desktop_paths[0], None
        # Prefer a matching desktop account, then keep an already connected
        # managed session if its newly prepared broker terminal is closed.
        candidates = sorted(desktop_paths, key=lambda path: path != self.terminal_path)
        if not managed_available:
            candidates.extend(other_managed)
        for candidate in candidates:
            initialized, _ = self.ensure_initialized(candidate, timeout=3000)
            if initialized and self.connected_account(numeric_login, server) is not None:
                return candidate, None
        if managed_available:
            return managed_terminal, None
        if not desktop_paths:
            if self.initialized:
                mt5.shutdown()
                self.initialized = False
            return None, failure(
                "MT5_TERMINAL_CLOSED",
                "Open your broker's MetaTrader 5 on the bridge computer, sign in, and try again.",
            )
        if len(desktop_paths) == 1:
            return desktop_paths[0], None

        configured = normalized_windows_path(configured_path) if configured_path else None
        if configured in desktop_paths:
            return configured, None
        return None, failure(
            "MT5_TERMINAL_AMBIGUOUS",
            "Sign in to this account in a separate MT5 terminal and try again.",
        )

    def refresh_process_state(self):
        if self.initialized and self.terminal_path and not terminal_process_is_running(self.terminal_path):
            mt5.shutdown()
            self.initialized = False

    def ensure_initialized(self, terminal_path, startup_credentials=None, timeout=30000):
        self.last_initialize_error = None
        dedicated = self.is_managed_terminal(terminal_path)
        running = terminal_process_is_running(terminal_path)
        if not running and not (dedicated and startup_credentials is not None):
            if self.initialized:
                mt5.shutdown()
            self.initialized = False
            self.terminal_path = terminal_path
            return False, False

        if running and self.initialized and self.terminal_path == terminal_path:
            # The process can still be running (or have restarted at the same
            # path) after its IPC session dies. Reattach instead of retaining a
            # stale initialized flag forever. A broker disconnect alone does
            # not require reinitialization when terminal_info is still readable.
            if mt5.terminal_info() is not None:
                return True, False

        if self.initialized:
            mt5.shutdown()
            self.initialized = False

        self.terminal_path = terminal_path
        options = {"portable": True} if dedicated else {}
        if startup_credentials is not None:
            options.update(startup_credentials)
        self.initialized = bool(mt5.initialize(terminal_path, timeout=timeout, **options))
        if not self.initialized:
            self.last_initialize_error = mt5.last_error()
        if dedicated and self.initialized:
            info = mt5.terminal_info()
            expected = normalized_windows_path(os.path.dirname(terminal_path))
            if (
                info is None
                or normalized_windows_path(info.path) != expected
                or normalized_windows_path(info.data_path) != expected
            ):
                self.last_initialize_error = (None, "MetaTrader attached to a different terminal or data directory.")
                mt5.shutdown()
                self.initialized = False
        return self.initialized, self.initialized and startup_credentials is not None

    def connected_account(self, numeric_login, server):
        terminal = mt5.terminal_info()
        account = mt5.account_info()
        if (
            terminal is not None
            and bool(terminal.connected)
            and account is not None
            and int(account.login) == numeric_login
            and str(account.server).casefold() == server.casefold()
        ):
            return account
        return None

    def wait_for_connection(self, numeric_login, server, timeout):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            account = self.connected_account(numeric_login, server)
            if account is not None:
                return account
            time.sleep(0.5)
        return None

    def authorize(self, numeric_login, password, server, verify_password=False):
        self.last_login_error = None
        account = self.connected_account(numeric_login, server)
        dedicated = self.is_managed_terminal(self.terminal_path)
        if account is None and not dedicated:
            return None
        if account is not None and not verify_password:
            return account

        logged_in = mt5.login(
            numeric_login,
            password=password,
            server=server,
            timeout=45000 if verify_password else 15000,
        )
        if not logged_in:
            self.last_login_error = mt5.last_error()
            return None

        return self.wait_for_connection(numeric_login, server, timeout=5)

    def market_data(self, request):
        login, server = request.get("login"), request.get("server")
        if not isinstance(login, str) or not login.isascii() or not login.isdigit() or len(login) > 20 or not isinstance(server, str) or not 0 < len(server) <= 160:
            return failure("INVALID_INPUT", "The broker account is required.")
        paths = sorted(running_terminal_paths(), key=lambda path: path != self.terminal_path)
        for path in paths[:3]:
            initialized, _ = self.ensure_initialized(path, timeout=1800)
            if not initialized or not self.replay_terminal_info(path):
                continue
            account = self.connected_account(int(login), server)
            if account is None:
                continue
            terminal = mt5.terminal_info()
            if terminal is None:
                break
            source = hashlib.sha256(normalized_windows_path(terminal.data_path).encode()).hexdigest()[:24]
            if request.get("operation") == "backtest_history":
                try:
                    result = read_backtest(mt5, request, account)
                except CandleHistoryError as error:
                    return failure(error.code, str(error))
                except (ValueError, TypeError, KeyError, OverflowError):
                    return failure("MT5_CANDLE_INPUT", "Invalid history request.")
            elif request.get("symbol") is None:
                symbols = visible_symbols(mt5)
                if symbols is None:
                    return failure("MT5_MARKET_READ_FAILED", "Could not read Market Watch.")
                result = {"symbols": symbols}
            else:
                offset = MARKET_CLOCK_OFFSETS.get(str(account.server).casefold(), MT5_TIME_OFFSET_SECONDS)
                snapshot = read_market_symbol(mt5, request["symbol"], offset)
                if snapshot is None:
                    return failure("MT5_SYMBOL_UNAVAILABLE", "Choose an exact symbol visible in Market Watch.")
                result = {"snapshot": snapshot}
            after = self.replay_terminal_info(path)
            if after is None or after.data_path != terminal.data_path or self.connected_account(int(login), server) is None:
                break
            return {"ok": True, "version": MARKET_DATA_VERSION, "session": MARKET_SESSION_ID, "source": source,
                    "capturedAt": time.time_ns() // 1_000_000, "login": str(account.login), "server": str(account.server), **result}
        return failure("MT5_ACCOUNT_NOT_ACTIVE" if paths else "MT5_TERMINAL_CLOSED", "The connected broker account must be open on the bridge computer.")

    def execute(self, request):
        operation = str(request.get("operation") or "snapshot")
        if operation in ("market_data", "backtest_history"):
            return self.market_data(request)
        if operation == "replay_accounts":
            return self.open_replay_accounts()
        terminal_path = str(request.get("terminalPath") or "").strip()
        login = str(request.get("login") or "").strip()
        password = str(request.get("password") or "")
        server = str(request.get("server") or "").strip()

        if not login or not password or not server:
            return failure("MISSING_CONFIGURATION", "Server, login and password are required.")
        if any("\r" in value or "\n" in value for value in (login, password, server)):
            return failure("INVALID_CONFIGURATION", "MT5 connection values contain invalid characters.")
        try:
            numeric_login = int(login)
        except ValueError:
            return failure("INVALID_LOGIN", "The MetaTrader login must be numeric.")
        if not 0 < numeric_login < 2**64:
            return failure("INVALID_LOGIN", "The MetaTrader login is outside the supported range.")

        if operation == "candles":
            return self.replay_candles(request, numeric_login, server)
        # The connect form may start its managed terminal. Scheduled sync only
        # attaches to a running terminal so closing the window pauses that session.
        interactive_connect = operation == "snapshot"
        terminal_path, selection_error = self.select_terminal(
            terminal_path, numeric_login, password, server,
            allow_launch=interactive_connect, prefer_managed=interactive_connect,
        )
        if selection_error:
            return selection_error

        dedicated = self.is_managed_terminal(terminal_path)
        startup_credentials = None
        if dedicated and interactive_connect:
            startup_credentials = {"login": numeric_login, "password": password, "server": server}

        initialized, _ = self.ensure_initialized(terminal_path, startup_credentials)
        if not initialized:
            error = self.last_initialize_error or mt5.last_error()
            if startup_credentials is not None and error[0] == mt5.RES_E_AUTH_FAILED:
                return failure("MT5_AUTH_FAILED", "MT5 rejected the login, password, or broker server.")
            if startup_credentials is not None and error[0] == mt5.RES_E_INTERNAL_FAIL_TIMEOUT:
                return failure("MT5_TIMEOUT", "MetaTrader timed out while connecting to the broker.")
            if not terminal_process_is_running(terminal_path):
                return failure(
                    "MT5_TERMINAL_CLOSED",
                    "The Inguardy MT5 sync terminal could not be started."
                    if dedicated and interactive_connect else
                    "MetaTrader is closed. Start the configured terminal manually to resume synchronization.",
                )
            return failure("MT5_INITIALIZE_FAILED", f"MetaTrader initialization failed ({error[0]}): {error[1]}")

        account = self.authorize(
            numeric_login,
            password,
            server,
            verify_password=interactive_connect,
        )
        if account is None:
            error = self.last_login_error or mt5.last_error()
            if self.last_login_error and error[0] == mt5.RES_E_AUTH_FAILED:
                return failure(
                    "MT5_AUTH_FAILED",
                    f"MT5 rejected the login, password, or broker server ({error[0]}): {error[1]}",
                )
            if self.last_login_error and error[0] == mt5.RES_E_INTERNAL_FAIL_TIMEOUT:
                return failure("MT5_TIMEOUT", f"MetaTrader login timed out ({error[0]}): {error[1]}")
            if self.last_login_error is None and not dedicated and (operation == "snapshot" or mt5.account_info()):
                return failure(
                    "MT5_ACCOUNT_NOT_ACTIVE",
                    "Sign in to this trading account in an open MetaTrader 5 terminal to sync it.",
                )
            return failure(
                "MT5_NOT_CONNECTED",
                f"MetaTrader could not establish a broker connection ({error[0]}): {error[1]}",
            )

        positions = mt5.positions_get()
        if positions is None:
            error = mt5.last_error()
            return failure("POSITIONS_FAILED", f"Could not read open positions ({error[0]}): {error[1]}")
        orders = mt5.orders_get()
        if orders is None:
            error = mt5.last_error()
            return failure("ORDERS_FAILED", f"Could not read pending orders ({error[0]}): {error[1]}")

        deals = []
        history_orders = []
        response = {
            "ok": True,
            "account": serialize_tuple(account),
            "terminal": serialize_tuple(mt5.terminal_info()),
            "positions": [serialize_tuple(position) for position in positions],
            "orders": [serialize_tuple(order) for order in orders],
            "deals": [],
            "historyOrders": [],
            "symbols": [],
        }

        if operation == "chart":
            try:
                response["chart"] = render_mt5_chart(mt5, request)
            except Exception as error:
                return failure("CHART_CAPTURE_FAILED", f"Could not render MT5 chart: {error}")

        if operation == "sync":
            date_from = to_mt5_server_time(parse_datetime(request.get("from")))
            date_to = to_mt5_server_time(parse_datetime(request.get("to")))
            if date_from is None or date_to is None or date_from >= date_to:
                return failure("INVALID_RANGE", "A valid synchronization date range is required.")
            deals = mt5.history_deals_get(date_from, date_to)
            if deals is None:
                error = mt5.last_error()
                return failure("HISTORY_FAILED", f"Could not read trading history ({error[0]}): {error[1]}")
            history_orders = mt5.history_orders_get(date_from, date_to)
            if history_orders is None:
                error = mt5.last_error()
                return failure("ORDER_HISTORY_FAILED", f"Could not read order history ({error[0]}): {error[1]}")
            response["deals"] = [serialize_tuple(deal) for deal in deals]
            response["historyOrders"] = [serialize_tuple(order) for order in history_orders]

            try:
                recovered_deals, recovered_orders, recovered_ids = reconcile_position_history(
                    mt5, request.get("positionIds") or [], positions
                )
            except (ValueError, RuntimeError) as error:
                return failure("RECONCILIATION_FAILED", str(error))
            response["reconciliation"] = {
                "deals": [serialize_tuple(deal) for deal in recovered_deals],
                "historyOrders": [serialize_tuple(order) for order in recovered_orders],
                "positionIds": recovered_ids,
            }
            deals = list(deals) + recovered_deals
            history_orders = list(history_orders) + recovered_orders

        response["symbols"] = [
            serialize_tuple(info)
            for info in collect_symbol_infos(mt5, positions, orders, deals, history_orders)
        ]

        if self.connected_account(numeric_login, server) is None:
            return failure("MT5_ACCOUNT_NOT_ACTIVE", "The MT5 account changed while reading its data. Try again.")
        return response


SESSION = TerminalSession(sync_terminal_path=SYNC_TERMINAL_PATH, broker_terminal_paths=broker_sync_terminals())
MT5_LOCK = threading.Lock()


def prepare_mt5_route(server):
    if not SESSION.broker_terminal(server):
        prepare_broker("MT5", server, SESSION.sync_terminal_path)


class BridgeHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        return

    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=True, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            if not MT5_LOCK.acquire(blocking=False):
                self.send_json(200, {"ok": True, "busy": True, "historyVersion": 2, "marketDataVersion": MARKET_DATA_VERSION})
                return
            try:
                SESSION.refresh_process_state()
                terminal = mt5.terminal_info() if SESSION.initialized else None
                state = {
                    "ok": True, "initialized": SESSION.initialized,
                    "connected": bool(terminal and terminal.connected),
                    "historyVersion": 2, "marketDataVersion": MARKET_DATA_VERSION,
                }
            finally:
                MT5_LOCK.release()
            self.send_json(200, state)
            return
        self.send_json(404, failure("NOT_FOUND", "Not found"))

    def do_POST(self):
        market_route = self.path == "/bridge/market-data"
        if self.path != "/bridge" and not market_route:
            self.send_json(404, failure("NOT_FOUND", "Not found"))
            return
        if (market_route and not BRIDGE_SECRET) or (BRIDGE_SECRET and not hmac.compare_digest(self.headers.get("X-MT5-Bridge-Secret", "").encode(), BRIDGE_SECRET.encode())):
            self.send_json(401, failure("UNAUTHORIZED", "Unauthorized"))
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > (1024 if market_route else 50 * 1024 * 1024):
                self.send_json(400, failure("INVALID_INPUT", "Invalid request size"))
                return
            request = json.loads(self.rfile.read(length).decode("utf-8"))
            if not isinstance(request, dict):
                self.send_json(400, failure("INVALID_INPUT", "A connection request is required."))
                return
            operation = request.get("operation") or "snapshot"
            if (operation in ("market_data", "backtest_history")) != market_route or (market_route and request.get("platform") == "MT4"):
                self.send_json(400, failure("INVALID_INPUT", "Market-data request rejected."))
                return
            server = str(request.get("server") or "").strip()
            if operation == "lookup_broker":
                try:
                    if request.get("platform") == "MT4":
                        terminal_source(server, allow_discovery=True)
                    else:
                        prepare_mt5_route(server)
                    self.send_json(200, {"ok": True})
                except (Mt4Error, BrokerDiscoveryError) as error:
                    self.send_json(200, failure(error.code, str(error)))
                return
            lookup_error = None
            if request.get("platform") == "MT4":
                result = run_mt4_bridge(request)
            else:
                if operation == "snapshot" and server and request.get("login") and request.get("password"):
                    try:
                        prepare_mt5_route(server)
                    except BrokerDiscoveryError as error:
                        if error.code == "MT_BROKER_DISCOVERY_BUSY":
                            self.send_json(200, failure(error.code, str(error)))
                            return
                        lookup_error = error
                if not MT5_LOCK.acquire(timeout=0.15 if operation in ("market_data", "backtest_history") else 4):
                    self.send_json(200, failure("MT5_TERMINAL_BUSY", "The MetaTrader 5 service is busy. Try again in a moment."))
                    return
                try:
                    result = SESSION.execute(request)
                finally:
                    MT5_LOCK.release()
                if lookup_error and result.get("errorCode") in ("MT5_TIMEOUT", "MT5_NOT_CONNECTED", "MT5_INITIALIZE_FAILED"):
                    result = failure(lookup_error.code, str(lookup_error))
            if request.get("operation") == "snapshot" and not result.get("ok"):
                print(json.dumps({"event": "metatrader_connect_failed", "platform": "MT4" if request.get("platform") == "MT4" else "MT5",
                                  "code": result["errorCode"]}), flush=True)
            self.send_json(200, result)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as error:
            self.send_json(500, failure("BRIDGE_FAILURE", f"MetaTrader bridge failed: {type(error).__name__}"))


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), BridgeHandler)
    print(json.dumps({"event": "mt5_bridge_started", "host": HOST, "port": PORT}), flush=True)
    try:
        server.serve_forever()
    finally:
        mt5.shutdown()

