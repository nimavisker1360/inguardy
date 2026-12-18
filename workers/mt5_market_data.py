"""Read-only, request-scoped market snapshots from an attached MT5 terminal."""

import math
import time
import uuid
from collections import defaultdict

VERSION = 1
SESSION_ID = uuid.uuid4().hex
MAX_LEVELS = 20
MAX_BOOK_ROWS = 4096
MAX_SYMBOLS = 60


def number(value, *, nonzero=False):
    if type(value) not in (int, float) or not math.isfinite(value) or abs(value) > 1e12:
        return None
    return None if nonzero and value == 0 else value


def valid_symbol(name):
    return isinstance(name, str) and 0 < len(name) <= 64 and name == name.strip() and name.isprintable()


def symbol_metadata(info):
    # The exact broker name is also the display name unless there is a verified alias.
    return {
        "symbol": info.name,
        "digits": info.digits if type(info.digits) is int and 0 <= info.digits <= 12 else None,
        "point": number(info.point, nonzero=True),
        "tickSize": number(info.trade_tick_size, nonzero=True),
        "depthLevels": max(0, min(10_000, info.ticks_bookdepth)) if type(info.ticks_bookdepth) is int else None,
    }


def visible_symbols(mt5):
    rows = mt5.symbols_get()
    if rows is None:
        return None
    return sorted({row.name for row in rows if row.visible and valid_symbol(row.name)})[:MAX_SYMBOLS]


def quote_snapshot(tick, offset_seconds=0):
    if tick is None:
        return None
    bid, ask = number(tick.bid, nonzero=True), number(tick.ask, nonzero=True)
    source_time = (tick.time_msc or tick.time * 1000) - offset_seconds * 1000
    if bid is None or ask is None or ask < bid or type(source_time) is not int or source_time <= 0:
        return None
    return {"bid": bid, "ask": ask, "last": number(tick.last, nonzero=True), "sourceTime": source_time}


def book_snapshot(mt5, symbol):
    if not mt5.market_book_add(symbol):
        code = mt5.last_error()[0]
        return {"status": "unsupported" if code == mt5.RES_E_UNSUPPORTED else "subscriptionFailed"}
    try:
        rows = mt5.market_book_get(symbol)
        if not rows:
            # The first read may arrive before the broker's snapshot.
            time.sleep(0.12)
            rows = mt5.market_book_get(symbol)
        collected_at = time.time_ns() // 1_000_000
    finally:
        mt5.market_book_release(symbol)

    if rows is None:
        return {"status": "readFailed"}
    if len(rows) > MAX_BOOK_ROWS:
        return {"status": "readFailed"}

    sides = {mt5.BOOK_TYPE_BUY: defaultdict(list), mt5.BOOK_TYPE_SELL: defaultdict(list)}
    for row in rows:
        if row.type not in sides:
            continue
        price = number(row.price, nonzero=True)
        # Python BookInfo exposes volume_dbl. Older builds may expose integer volume only.
        quantity = number(getattr(row, "volume_dbl", row.volume), nonzero=True)
        if price is None or quantity is None or quantity < 0:
            return {"status": "readFailed"}
        sides[row.type][price].append(quantity)

    def levels(side, descending):
        return [{"price": price, "quantity": math.fsum(side[price])}
                for price in sorted(side, reverse=descending)[:MAX_LEVELS]]

    bids, asks = levels(sides[mt5.BOOK_TYPE_BUY], True), levels(sides[mt5.BOOK_TYPE_SELL], False)
    if not bids and not asks:
        return {"status": "empty", "collectedAt": collected_at}
    if bids and asks and bids[0]["price"] >= asks[0]["price"]:
        return {"status": "readFailed"}
    return {"status": "available" if bids and asks else "partial", "collectedAt": collected_at,
            "bids": bids, "asks": asks, "limit": MAX_LEVELS, "unit": "lots"}


def read_market_symbol(mt5, symbol, offset_seconds=0):
    if not valid_symbol(symbol):
        return None
    info = mt5.symbol_info(symbol)
    if info is None or info.name != symbol or not info.visible:
        return None
    # Market Watch is the operator's symbol allowlist. Do not change it here.
    quote = quote_snapshot(mt5.symbol_info_tick(symbol), offset_seconds)
    return {"instrument": symbol_metadata(info), "quote": quote, "depth": book_snapshot(mt5, symbol)}
