"""Get trade-server settings from MetaTrader's own broker chooser.

The chooser runs on a private Windows desktop with no account credentials.
Only its server catalogue is retained after an exact match.
"""

import ctypes
from ctypes import wintypes
from hashlib import sha256
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import threading
import time


LOOKUP_LOCK = threading.Lock()
LOOKUP_SECONDS = 28
DESKTOP_ACCESS = 0x01FF
WM_COMMAND = 0x0111
WM_CLOSE = 0x0010
WM_SETTEXT = 0x000C
WM_KEYDOWN = 0x0100
LVM_GETITEMCOUNT = 0x1004
LVM_GETHEADER = 0x101F


class BrokerDiscoveryError(RuntimeError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


class StartupInfo(ctypes.Structure):
    _fields_ = [
        ("size", wintypes.DWORD), ("reserved", wintypes.LPWSTR), ("desktop", wintypes.LPWSTR),
        ("title", wintypes.LPWSTR), ("x", wintypes.DWORD), ("y", wintypes.DWORD),
        ("width", wintypes.DWORD), ("height", wintypes.DWORD), ("columns", wintypes.DWORD),
        ("rows", wintypes.DWORD), ("fill", wintypes.DWORD), ("flags", wintypes.DWORD),
        ("show", wintypes.WORD), ("reserved_size", wintypes.WORD), ("reserved_data", ctypes.c_void_p),
        ("stdin", wintypes.HANDLE), ("stdout", wintypes.HANDLE), ("stderr", wintypes.HANDLE),
    ]


class ProcessInfo(ctypes.Structure):
    _fields_ = [
        ("process", wintypes.HANDLE), ("thread", wintypes.HANDLE),
        ("pid", wintypes.DWORD), ("thread_id", wintypes.DWORD),
    ]


def bind(dll, name, result, *args):
    function = getattr(dll, name)
    function.restype = result
    function.argtypes = args
    return function


class BrokerChooser:
    def __init__(self, executable, version, startup_config=None):
        user32 = ctypes.WinDLL("user32", use_last_error=True)
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        self.enum_callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
        self.create_desktop = bind(user32, "CreateDesktopW", wintypes.HANDLE, wintypes.LPCWSTR, wintypes.LPCWSTR,
                                   ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p)
        self.close_desktop = bind(user32, "CloseDesktop", wintypes.BOOL, wintypes.HANDLE)
        self.thread_desktop = bind(user32, "GetThreadDesktop", wintypes.HANDLE, wintypes.DWORD)
        self.set_thread_desktop = bind(user32, "SetThreadDesktop", wintypes.BOOL, wintypes.HANDLE)
        self.thread_id = bind(kernel32, "GetCurrentThreadId", wintypes.DWORD)
        self.enum_desktop = bind(user32, "EnumDesktopWindows", wintypes.BOOL, wintypes.HANDLE,
                                 self.enum_callback, wintypes.LPARAM)
        self.enum_children = bind(user32, "EnumChildWindows", wintypes.BOOL, wintypes.HWND,
                                  self.enum_callback, wintypes.LPARAM)
        self.window_pid = bind(user32, "GetWindowThreadProcessId", wintypes.DWORD, wintypes.HWND,
                               ctypes.POINTER(wintypes.DWORD))
        self.class_name = bind(user32, "GetClassNameW", ctypes.c_int, wintypes.HWND, wintypes.LPWSTR, ctypes.c_int)
        self.control_id = bind(user32, "GetDlgCtrlID", ctypes.c_int, wintypes.HWND)
        self.parent = bind(user32, "GetParent", wintypes.HWND, wintypes.HWND)
        self.menu = bind(user32, "GetMenu", wintypes.HMENU, wintypes.HWND)
        self.get_rect = bind(user32, "GetWindowRect", wintypes.BOOL, wintypes.HWND, ctypes.POINTER(wintypes.RECT))
        self.post = bind(user32, "PostMessageW", wintypes.BOOL, wintypes.HWND, wintypes.UINT,
                         wintypes.WPARAM, wintypes.LPARAM)
        self.send = bind(user32, "SendMessageTimeoutW", wintypes.LPARAM, wintypes.HWND, wintypes.UINT,
                         wintypes.WPARAM, wintypes.LPARAM, wintypes.UINT, wintypes.UINT,
                         ctypes.POINTER(ctypes.c_size_t))
        self.create_process = bind(kernel32, "CreateProcessW", wintypes.BOOL, wintypes.LPCWSTR, wintypes.LPWSTR,
                                   ctypes.c_void_p, ctypes.c_void_p, wintypes.BOOL, wintypes.DWORD, ctypes.c_void_p,
                                   wintypes.LPCWSTR, ctypes.POINTER(StartupInfo), ctypes.POINTER(ProcessInfo))
        self.wait_process = bind(kernel32, "WaitForSingleObject", wintypes.DWORD, wintypes.HANDLE, wintypes.DWORD)
        self.terminate = bind(kernel32, "TerminateProcess", wintypes.BOOL, wintypes.HANDLE, wintypes.UINT)
        self.close_handle = bind(kernel32, "CloseHandle", wintypes.BOOL, wintypes.HANDLE)
        self.executable = executable
        self.version = version
        self.startup_config = startup_config
        self.desktop = None
        self.previous_desktop = None
        self.main = None
        self.dialog = None
        self.process = ProcessInfo()

    def __enter__(self):
        name = f"InguardyBroker-{os.getpid()}-{time.monotonic_ns()}"
        self.previous_desktop = self.thread_desktop(self.thread_id())
        self.desktop = self.create_desktop(name, None, None, 0, DESKTOP_ACCESS, None)
        if not self.desktop:
            raise ctypes.WinError(ctypes.get_last_error())
        arguments = [str(self.executable), "/portable"]
        if self.startup_config:
            arguments.append(str(self.startup_config))
        arguments = ctypes.create_unicode_buffer(subprocess.list2cmdline(arguments))
        startup = StartupInfo(size=ctypes.sizeof(StartupInfo), desktop=name, flags=1, show=0)
        if not self.create_process(str(self.executable), arguments, None, None, False, 0, None,
                                   str(self.executable.parent), ctypes.byref(startup), ctypes.byref(self.process)):
            error = ctypes.WinError(ctypes.get_last_error())
            self.release_desktop()
            raise error
        self.close_handle(self.process.thread)
        return self

    def __exit__(self, *_):
        if self.dialog:
            self.post(self.dialog, WM_CLOSE, 0, 0)
        if self.main:
            self.post(self.main, WM_CLOSE, 0, 0)
        if self.wait_process(self.process.process, 1400) == 258:
            self.terminate(self.process.process, 0)
            self.wait_process(self.process.process, 4000)
        self.close_handle(self.process.process)
        self.release_desktop()

    def release_desktop(self):
        if self.previous_desktop:
            self.set_thread_desktop(self.previous_desktop)
        self.close_desktop(self.desktop)

    def running(self):
        return self.wait_process(self.process.process, 0) == 258

    def kind(self, window):
        label = ctypes.create_unicode_buffer(100)
        self.class_name(window, label, len(label))
        return label.value

    def message(self, window, code, wparam=0, lparam=0):
        result = ctypes.c_size_t()
        if self.send(window, code, wparam, lparam, 2, 500, ctypes.byref(result)):
            return result.value
        return None

    def elements(self, parent=None):
        found = []

        @self.enum_callback
        def collect(window, _):
            pid = wintypes.DWORD()
            self.window_pid(window, ctypes.byref(pid))
            if pid.value == self.process.pid:
                found.append(window)
            return True

        if parent:
            self.enum_children(parent, collect, 0)
        else:
            self.enum_desktop(self.desktop, collect, 0)
        return found

    def controls(self, dialog):
        return {self.control_id(window): window for window in self.elements(dialog)}

    def click(self, button):
        self.post(self.parent(button), WM_COMMAND, self.control_id(button), button)

    def wait_until(self, lookup, deadline):
        while time.monotonic() < deadline and self.running():
            value = lookup()
            if value:
                return value
            time.sleep(0.25)
        return None

    def open(self, deadline):
        expected = "MetaQuotes::MetaTrader::5.00" if self.version == "MT5" else "MetaQuotes::MetaTrader::4.00"
        command = 32919 if self.version == "MT5" else 33116
        chooser_list = 10729 if self.version == "MT5" else 1296
        next_open = time.monotonic() + 6

        def find_dialog():
            nonlocal next_open
            for window in self.elements():
                kind = self.kind(window)
                if kind == expected:
                    self.main = window
                elif kind == "#32770":
                    controls = self.controls(window)
                    if chooser_list in controls:
                        self.dialog = window
                        return controls
            if self.main and self.menu(self.main) and time.monotonic() >= next_open:
                self.post(self.main, WM_COMMAND, command, 0)
                next_open = time.monotonic() + 3
            return None

        return self.wait_until(find_dialog, deadline)

    def verify_mt5(self, controls, server, deadline):
        edit, search, listing = (controls.get(key) for key in (10814, 10815, 10729))
        next_button = controls.get(12324)
        if not all((edit, search, listing, next_button)):
            return False
        initial_count = self.message(listing, LVM_GETITEMCOUNT)
        term = ctypes.create_unicode_buffer(server)
        if not self.message(edit, WM_SETTEXT, 0, ctypes.addressof(term)):
            return False
        self.click(search)

        def more_results():
            count = self.message(listing, LVM_GETITEMCOUNT)
            return count is not None and initial_count is not None and count > initial_count

        self.wait_until(more_results, min(deadline - 4, time.monotonic() + 9))
        if not self.message(listing, LVM_GETITEMCOUNT):
            return False
        self.click(next_button)

        def exact_server():
            combo = self.controls(self.dialog).get(10139)
            if not combo or self.kind(combo) != "ComboBox":
                return False
            count = self.message(combo, 0x0146)  # CB_GETCOUNT
            if count is None:
                return False
            for index in range(min(count, 256)):
                buffer = ctypes.create_unicode_buffer(512)
                length = self.message(combo, 0x0149, index)  # CB_GETLBTEXTLEN
                if length is not None and length < len(buffer):
                    self.message(combo, 0x0148, index, ctypes.addressof(buffer))  # CB_GETLBTEXT
                    if buffer.value.casefold() == server.casefold():
                        return True
            return False

        return bool(self.wait_until(exact_server, min(deadline, time.monotonic() + 4)))

    def verify_mt4(self, controls, server, deadline):
        listing, scan = (controls.get(key) for key in (1296, 1281))
        if not listing or not scan or self.message(listing, LVM_GETITEMCOUNT) != 1:
            return False
        header = self.message(listing, LVM_GETHEADER)
        list_rect, header_rect = wintypes.RECT(), wintypes.RECT()
        if not header or not self.get_rect(listing, ctypes.byref(list_rect)) or not self.get_rect(header, ctypes.byref(header_rect)):
            return False
        # A clean MT4 profile's sole row is its inline broker-search field.
        y = header_rect.bottom - list_rect.top + 6
        point = (y << 16) | 30
        for event, flag in ((0x0201, 1), (0x0202, 0), (0x0203, 1), (0x0202, 0)):
            self.post(listing, event, flag, point)
        edit = self.wait_until(
            lambda: next((window for window in self.elements(self.dialog) if self.kind(window) == "Edit"), None),
            min(deadline, time.monotonic() + 3),
        )
        if not edit:
            return False
        name = ctypes.create_unicode_buffer(server)
        if not self.message(edit, WM_SETTEXT, 0, ctypes.addressof(name)):
            return False
        catalogue = self.executable.parent / "config" / "servers.ini"
        initial_size = catalogue.stat().st_size if catalogue.exists() else 0
        self.post(edit, WM_KEYDOWN, 0x0D, 0)

        def settings_downloaded():
            count = self.message(listing, LVM_GETITEMCOUNT) or 0
            return count > 1 and catalogue.is_file() and catalogue.stat().st_size > initial_size

        # MT4 returns a catalogue for the broker group. The separate
        # authenticated snapshot must report the exact requested server.
        if self.wait_until(settings_downloaded, min(deadline, time.monotonic() + 4)):
            return True
        self.click(scan)
        return bool(self.wait_until(settings_downloaded, deadline))


def cache_root():
    return Path(os.environ.get("MT_BROKER_CACHE_DIR") or
                (Path(os.environ.get("LOCALAPPDATA", tempfile.gettempdir())) / "InguardyMetaTraderBrokers")).resolve()


def managed_broker_path(path):
    return bool(path) and cache_root() in Path(path).resolve().parents


def cache_directory(platform, server):
    key = sha256(server.strip().casefold().encode("utf-8")).hexdigest()
    return cache_root() / platform / key


def prepared_mt5_terminal(server):
    terminal = cache_directory("MT5", server) / "terminal64.exe"
    catalogue = terminal.parent / "config" / "servers.dat"
    return str(terminal) if terminal.is_file() and catalogue.is_file() and catalogue.stat().st_size else None


def prepared_mt4_catalogue(server):
    catalogue = cache_directory("MT4", server) / "config" / "servers.ini"
    return catalogue if catalogue.is_file() and catalogue.stat().st_size else None


def search_name_allowed(server):
    return isinstance(server, str) and 3 <= len(server) <= 160 and any(c.isalpha() for c in server) and bool(
        re.fullmatch(r"[\w .+&()#'\-]+", server)
    )


def find_catalogue(directory, source, licence, platform, server):
    deadline = time.monotonic() + LOOKUP_SECONDS
    for attempt in range(2):
        probe = directory / str(attempt) / source.name
        probe.parent.mkdir()
        shutil.copyfile(source, probe)
        if licence.is_file():
            (probe.parent / "config").mkdir()
            shutil.copyfile(licence, probe.parent / "config" / licence.name)

        with BrokerChooser(probe, platform) as chooser:
            open_deadline = deadline - 5
            if attempt == 0:
                open_deadline = min(open_deadline, time.monotonic() + 11)
            controls = chooser.open(open_deadline)
            if not controls:
                continue
            verify = chooser.verify_mt5 if platform == "MT5" else chooser.verify_mt4
            if not verify(controls, server, deadline):
                raise BrokerDiscoveryError("MT_BROKER_NOT_FOUND", "MetaTrader could not find that exact broker server.")
        return probe.parent / "config" / ("servers.dat" if platform == "MT5" else "servers.ini")
    raise BrokerDiscoveryError("MT_BROKER_DISCOVERY_UNAVAILABLE", "MetaTrader could not open its broker chooser.")


def prepare_broker(platform, server, executable):
    cached = prepared_mt5_terminal if platform == "MT5" else prepared_mt4_catalogue
    if cached(server):
        return
    if os.name != "nt" or not executable or not Path(executable).is_file():
        raise BrokerDiscoveryError("MT_BROKER_DISCOVERY_UNAVAILABLE", "MetaTrader broker lookup is temporarily unavailable.")
    if not search_name_allowed(server):
        raise BrokerDiscoveryError("MT_BROKER_NOT_FOUND", "Enter the exact broker server name shown by MetaTrader.")
    if not LOOKUP_LOCK.acquire(timeout=2):
        raise BrokerDiscoveryError("MT_BROKER_DISCOVERY_BUSY", "MetaTrader broker lookup is busy. Try again in a moment.")
    try:
        if cached(server):
            return
        root = cache_root()
        root.mkdir(parents=True, exist_ok=True)
        candidate = cache_directory(platform, server)
        source = Path(executable)
        with tempfile.TemporaryDirectory(prefix="lookup-", dir=root) as work:
            directory = Path(work).resolve()
            if directory.parent != root:
                raise RuntimeError("Unexpected broker lookup directory")
            payload = directory / "payload"
            payload.mkdir()
            licence = source.parent / "config" / "terminal.lic"
            catalogue = find_catalogue(directory, source, licence, platform, server)
            if not catalogue.is_file() or catalogue.stat().st_size == 0:
                raise BrokerDiscoveryError("MT_BROKER_DISCOVERY_UNAVAILABLE", "MetaTrader could not save the broker settings.")
            (payload / "config").mkdir()
            if platform == "MT5":
                shutil.copyfile(source, payload / source.name)
            shutil.copyfile(catalogue, payload / "config" / catalogue.name)
            if licence.is_file():
                shutil.copyfile(licence, payload / "config" / licence.name)
            config = candidate / "config"
            config.mkdir(parents=True, exist_ok=True)
            if platform == "MT5":
                os.replace(payload / source.name, candidate / source.name)
            if licence.is_file():
                os.replace(payload / "config" / licence.name, config / licence.name)
            os.replace(payload / "config" / catalogue.name, config / catalogue.name)
    except OSError as error:
        raise BrokerDiscoveryError("MT_BROKER_DISCOVERY_UNAVAILABLE", "MetaTrader broker lookup could not be completed.") from error
    finally:
        LOOKUP_LOCK.release()
