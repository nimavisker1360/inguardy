"""Read MT4 in a disposable portable terminal on the Windows bridge host."""

import math
import os
from pathlib import Path
import re
import shutil
import tempfile
import threading
import time
from datetime import datetime, timezone
from mt_broker_discovery import BrokerChooser, BrokerDiscoveryError, prepare_broker, prepared_mt4_catalogue


ROOT = Path(__file__).resolve().parent
EXPERT = "InguardyMt4Snapshot"
LOCK = threading.Lock()
CLOCK_OFFSETS = {}
MAX_SNAPSHOT_BYTES = 16 * 1024 * 1024
HISTORY_ORDERS_PER_BATCH = 250


class Mt4Error(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def terminal_source(server, allow_discovery=False):
    configured = os.environ.get("MT4_TERMINAL_DIRECTORIES", "").split(os.pathsep)
    folders = [Path(folder.strip()) for folder in configured if folder.strip()]
    if not folders:
        root = Path(os.environ.get("ProgramFiles(x86)", "C:/Program Files (x86)"))
        folders = [root / "MetaTrader 4", *sorted(root.glob("*MT4*"))]
    executable = next((folder / "terminal.exe" for folder in folders if (folder / "terminal.exe").is_file()), None)
    profile = next((chart for folder in folders
                    for chart in (folder / "profiles" / "default").glob("chart01.*")), None)
    expert = ROOT / f"{EXPERT}.ex4"
    if executable is None or profile is None or not expert.is_file():
        raise Mt4Error("MT4_BRIDGE_UNAVAILABLE", "The MT4 connection service is temporarily unavailable.")
    for folder in folders:
        for definition in (folder / "config").glob("*.srv"):
            if definition.stem.casefold() == server.casefold():
                broker_executable = folder / "terminal.exe"
                return broker_executable if broker_executable.is_file() else executable, profile, definition, expert
    catalogue = prepared_mt4_catalogue(server)
    if catalogue is None and allow_discovery:
        prepare_broker("MT4", server, executable)
        catalogue = prepared_mt4_catalogue(server)
    if catalogue:
        return executable, profile, catalogue, expert
    raise Mt4Error("MT4_UNSUPPORTED_SERVER", "This MT4 broker server is not available for direct connections. Check the server name or connect with a key.")


def prepare_terminal(directory, source, login, password, server, include_history):
    executable, profile, definition, expert = source
    config = directory / "config"
    default_profile = directory / "profiles" / "default"
    experts_dir = directory / "MQL4" / "Experts"
    files_dir = directory / "MQL4" / "Files"
    for path in (config, default_profile, experts_dir, files_dir):
        path.mkdir(parents=True)
    shutil.copyfile(executable, directory / "terminal.exe")
    editor = executable.with_name("metaeditor.exe")
    if editor.is_file():
        shutil.copyfile(editor, directory / "metaeditor.exe")
    shutil.copyfile(profile, default_profile / profile.name)
    shutil.copyfile(definition, config / definition.name)
    shutil.copyfile(expert, experts_dir / expert.name)
    if include_history:
        (files_dir / "inguardy-history.flag").touch()

    startup = config / "inguardy.ini"
    profile_text = profile.read_text(encoding="ascii", errors="ignore")
    symbol = re.search(r"^symbol=([A-Za-z0-9._#-]+)$", profile_text, re.MULTILINE)
    startup.write_text("\n".join((
        "Profile=default",
        f"Login={login}",
        f"Password={password}",
        f"Server={definition.stem if definition.suffix.casefold() == '.srv' else server}",
        "AutoConfiguration=true",
        "ProxyEnable=false",
        "FTPEnable=false",
        "EnableNews=false",
        "EnableDDE=false",
        "ExpertsEnable=true",
        "ExpertsDllImport=false",
        "ExpertsExpImport=false",
        "ExpertsTrades=false",
        f"Symbol={symbol.group(1) if symbol else 'EURUSD'}",
        "Period=M1",
        f"Expert={EXPERT}",
        "",
    )), encoding="mbcs")
    return startup, files_dir


def decimal(value):
    number = float(value)
    if not math.isfinite(number):
        raise ValueError("Non-finite MT4 value")
    return number


def read_snapshot(path, login, server):
    if path.stat().st_size > MAX_SNAPSHOT_BYTES:
        raise Mt4Error("MT4_OUTPUT_LIMIT", "The MT4 snapshot exceeded the supported history size.")
    lines = path.read_text(encoding="utf-16").splitlines()
    if len(lines) < 2 or lines[-1] != "end":
        raise ValueError("Incomplete MT4 snapshot")
    tag, actual_login, actual_server, name, company, currency, balance, equity, profit, margin, free, mode, offset = lines[0].split(";")
    if tag != "account" or actual_login != login or actual_server.casefold() != server.casefold():
        raise Mt4Error("MT4_NOT_CONNECTED", "MT4 did not authorize the requested broker account.")
    account = dict(login=actual_login, server=actual_server, name=name, company=company,
                   currency=currency, balance=decimal(balance), equity=decimal(equity),
                   profit=decimal(profit), margin=decimal(margin), margin_free=decimal(free), trade_mode=int(mode))
    return account, lines[1:-1], int(offset) if offset else None


def empty_history():
    return {"deals": [], "historyOrders": [], "positionIds": []}


def parse_time(value):
    parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("Expected a timezone")
    return parsed.timestamp()


def snapshot_result(account, rows, offset, request):
    result = {"ok": True, "account": account, "terminal": {"connected": True},
              "positions": [], "orders": [], "deals": [], "historyOrders": [],
              "symbols": [], "reconciliation": empty_history()}
    if request["operation"] == "snapshot" or not rows:
        return result

    if offset is None:
        raise Mt4Error("MT4_CLOCK_UNAVAILABLE", "The MT4 broker clock has not updated. Synchronization will retry after the next market quote.")
    start = parse_time(request["from"])
    end = parse_time(request["to"])
    tracked = set(request.get("positionIds", []))
    historical = []
    for row in rows:
        tag, ticket, symbol, direction, opened, closed, lots, entry, exit_price, sl, tp, profit, swap, commission = row.split(";")
        if tag != "trade" or direction not in ("0", "1") or not ticket.isdecimal():
            raise ValueError("Invalid MT4 order")
        opened_at = int(opened) - offset
        order = dict(ticket=ticket, symbol=symbol, type=int(direction), sl=decimal(sl), tp=decimal(tp),
                     price_open=decimal(entry))
        if closed == "0":
            result["positions"].append(dict(**order, time=opened_at, volume=decimal(lots),
                                            profit=decimal(profit), swap=decimal(swap)))
            continue

        closed_at = int(closed) - offset
        if start <= closed_at <= end:
            historical.append((closed_at, opened_at, order, lots, entry, exit_price, profit, swap, commission))
        elif ticket in tracked and closed_at <= end:
            target = result["reconciliation"]
            target["positionIds"].append(ticket)
            append_closed_order(target, closed_at, opened_at, order, lots, entry, exit_price, profit, swap, commission)
    historical.sort(key=lambda row: row[0])
    cutoff = historical[min(len(historical), HISTORY_ORDERS_PER_BATCH) - 1][0] if historical else end
    for record in historical:
        if record[0] > cutoff:
            # MT4 timestamps are whole seconds. Include all tickets closing in
            # the same second, then advance to the last millisecond of it.
            through = datetime.fromtimestamp(cutoff + 0.999, tz=timezone.utc)
            result["historyThrough"] = through.isoformat(timespec="milliseconds")
            break
        append_closed_order(result, *record)
    return result


def append_closed_order(target, closed_at, opened_at, order, lots, entry, exit_price, profit, swap, commission):
    ticket = order["ticket"]
    target["historyOrders"].append(dict(**order, position_id=ticket, time_setup=opened_at))
    deal = dict(order=ticket, position_id=ticket, symbol=order["symbol"], volume=decimal(lots))
    target["deals"].extend((
        dict(**deal, ticket=ticket + ":open", type=order["type"], entry=0,
             time=opened_at, price=decimal(entry)),
        dict(**deal, ticket=ticket + ":close", type=1 - order["type"], entry=1,
             time=closed_at, price=decimal(exit_price), profit=decimal(profit),
             swap=decimal(swap), commission=decimal(commission)),
    ))


def wait_for_snapshot(process, startup, files_dir, login, server):
    path = files_dir / "inguardy-snapshot.csv"
    ready = files_dir / "inguardy-ready"
    deadline = time.monotonic() + 50
    while time.monotonic() < deadline:
        if ready.is_file():
            try:
                startup.unlink(missing_ok=True)
            except PermissionError:
                pass
        if path.is_file():
            try:
                return read_snapshot(path, login, server)
            except (OSError, UnicodeError, ValueError) as error:
                if isinstance(error, Mt4Error):
                    raise
        if not process.running():
            break
        # Only inspect the native log for fixed outcomes. Its contents can contain account details.
        for log in (startup.parent.parent / "logs").glob("*.log"):
            try:
                with log.open("rb") as stream:
                    stream.seek(max(0, log.stat().st_size - 16_384))
                    tail = stream.read().replace(b"\x00", b"").lower()
            except OSError:
                continue
            if b"invalid account" in tail or b"invalid password" in tail or b"authorization failed" in tail:
                raise Mt4Error("MT4_AUTH_FAILED", "MT4 rejected the login or password for this broker server.")
        time.sleep(0.5)
    if not ready.is_file():
        raise Mt4Error("MT4_INITIALIZE_FAILED", "The MT4 service could not start its read-only terminal.")
    raise Mt4Error("MT4_NOT_CONNECTED", "MT4 could not connect to the broker. Check the exact server and verify the broker account is active.")


def read_terminal(source, login, password, request):
    with tempfile.TemporaryDirectory(prefix="inguardy-mt4-") as temp:
        directory = Path(temp)
        startup, files_dir = prepare_terminal(directory, source, login, password, request["server"], request["operation"] == "sync")
        with BrokerChooser(directory / "terminal.exe", "MT4", startup) as process:
            return wait_for_snapshot(process, startup, files_dir, login, request["server"])


def run_mt4_bridge(request):
    operation = request.get("operation")
    login, server, password = (request.get(key) for key in ("login", "server", "password"))
    try:
        if (operation not in ("snapshot", "sync") or not isinstance(login, str)
                or not re.fullmatch(r"[0-9]{3,20}", login) or not 0 < int(login) <= 2**31 - 1
                or not isinstance(server, str) or not 1 <= len(server) <= 160
                or not isinstance(password, str) or not 1 <= len(password) <= 512
                or any(character in server or character in password for character in "\r\n\x00")):
            raise Mt4Error("MT4_INVALID_CONFIGURATION", "A valid MT4 server, account number and password are required.")
        if operation == "sync" and parse_time(request.get("from")) >= parse_time(request.get("to")):
            raise Mt4Error("INVALID_RANGE", "A valid synchronization date range is required.")

        source = terminal_source(server, allow_discovery=operation == "snapshot")
        if not LOCK.acquire(timeout=10):
            raise Mt4Error("MT4_TERMINAL_BUSY", "The MT4 service is busy. Try again in a moment.")
        try:
            account, rows, offset = read_terminal(source, str(int(login)), password, request)
            key = account["server"].casefold()
            if offset is not None:
                CLOCK_OFFSETS[key] = (offset, time.monotonic())
            elif key in CLOCK_OFFSETS:
                cached_offset, observed_at = CLOCK_OFFSETS[key]
                if time.monotonic() - observed_at <= 3 * 24 * 60 * 60:
                    offset = cached_offset
            return snapshot_result(account, rows, offset, request)
        finally:
            LOCK.release()
    except (Mt4Error, BrokerDiscoveryError) as error:
        return {"ok": False, "errorCode": error.code, "error": str(error)}
    except (KeyError, OSError, ValueError):
        return {"ok": False, "errorCode": "MT4_INITIALIZE_FAILED", "error": "The MT4 service could not read the broker account. Try again."}
