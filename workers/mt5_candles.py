from datetime import datetime, timedelta, timezone
import math
import os
import time

from mt5_chart import TIMEFRAMES, parse_datetime


class CandleHistoryError(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def broker_symbol(mt5, symbol):
    direct = mt5.symbol_info(symbol)
    if direct is not None:
        return direct.name

    # Prefer the broker's matching instrument over guessing a symbol suffix.
    aliases = {
        "XAUUSD": ("XAUUSD", "GOLD"),
        "NAS100": ("NAS100", "US100", "USTEC"),
        "US30": ("US30", "DJ30", "DJI"),
    }.get(symbol, (symbol,))
    catalog = mt5.symbols_get() or ()
    for alias in aliases:
        for item in catalog:
            if item.name.upper() == alias:
                return item.name

    matches = [
        item for item in catalog
        if (len(symbol) == 6 and (item.currency_base + item.currency_profit).upper() == symbol)
        or any(item.name.upper().startswith(alias + separator)
               for alias in aliases for separator in (".", "_", "-", "!"))
    ]
    watched = [item for item in matches if item.visible]
    if len(watched) == 1:
        return watched[0].name
    if len(matches) == 1:
        return matches[0].name
    raise CandleHistoryError("MT5_SYMBOL_UNAVAILABLE", "This broker has no unambiguous match for the requested instrument.")


def read_mt5_candles(mt5, request):
    symbol = str(request.get("symbol") or "").strip().upper()
    timeframe = TIMEFRAMES.get(request.get("timeframe"))
    count = request.get("bars")
    live = request.get("live") is True
    if not symbol or timeframe is None or type(count) is not int or not 1 <= count <= 4000:
        raise CandleHistoryError("MT5_CANDLE_INPUT", "Invalid MT5 candle request.")

    cutoff = datetime.now(timezone.utc)
    if not live:
        try:
            cutoff = min(parse_datetime(request.get("to")), cutoff)
        except (TypeError, ValueError) as error:
            raise CandleHistoryError("MT5_CANDLE_INPUT", "Invalid MT5 candle end time.") from error

    name = broker_symbol(mt5, symbol)
    if not mt5.symbol_select(name, True):
        raise CandleHistoryError("MT5_SYMBOL_UNAVAILABLE", "The broker instrument is unavailable.")

    offset = timedelta(hours=float(os.environ.get("MT5_TIME_OFFSET_HOURS", "0")))
    interval = timedelta(seconds=timeframe[1])
    last_open = cutoff - interval + offset
    rates = None
    for attempt in range(3):
        rates = (mt5.copy_rates_from_pos(name, timeframe[0], 0, count) if live
                 else mt5.copy_rates_from(name, timeframe[0], last_open, count))
        if rates is not None and len(rates):
            break
        if attempt < 2:
            time.sleep(0.5)
    if rates is None:
        raise CandleHistoryError("MT5_CANDLE_HISTORY_FAILED", "The broker could not provide historical candles.")

    candles = []
    for rate in rates:
        opening = datetime.fromtimestamp(int(rate["time"]), timezone.utc) - offset
        open_price, high, low, close = (float(rate[field]) for field in ("open", "high", "low", "close"))
        if (not live and opening + interval > cutoff) or not all(math.isfinite(price) and price > 0 for price in (open_price, high, low, close)):
            continue
        if high < max(open_price, close) or low > min(open_price, close):
            continue
        candles.append({
            "time": opening.isoformat().replace("+00:00", "Z"),
            "open": open_price,
            "high": high,
            "low": low,
            "close": close,
            "volume": int(rate["tick_volume"]),
        })
    return candles
