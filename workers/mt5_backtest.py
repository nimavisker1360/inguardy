"""Read-only history for an already verified terminal session."""
import json
import math
import os
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from mt5_chart import TIMEFRAMES, parse_datetime
from mt5_candles import CandleHistoryError

FRAMES = {**TIMEFRAMES, "W1": (32769, 604800)}
FIELDS = {
    "contractSize": "trade_contract_size", "tickSize": "trade_tick_size", "tickValue": "trade_tick_value",
    "pointSize": "point", "digits": "digits", "volumeMin": "volume_min", "volumeMax": "volume_max",
    "volumeStep": "volume_step", "baseCurrency": "currency_base", "profitCurrency": "currency_profit",
    "marginCurrency": "currency_margin", "swapLong": "swap_long", "swapShort": "swap_short",
    "swapMode": "swap_mode", "tripleDay": "swap_rollover3days", "spreadPoints": "spread",
    "calcMode": "trade_calc_mode", "chartMode": "chart_mode",
}


def stamp(value):
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def from_terminal(seconds, zone):
    wall = datetime.fromtimestamp(int(seconds), timezone.utc).replace(tzinfo=None)
    value = wall.replace(tzinfo=zone)
    if value.utcoffset() != value.replace(fold=1).utcoffset():
        raise CandleHistoryError("MT5_CLOCK", "Ambiguous broker clock. Use UTC history.")
    return value.astimezone(timezone.utc)


def read_backtest(mt5, request, account):
    try:
        config = json.loads(os.getenv("MT5_HISTORY_CONFIG", "{}")).get(account.server, {})
        clock = config.get("clock", "UTC")
        zone = ZoneInfo(clock) if clock != "UTC" else timezone.utc
    except (ValueError, AttributeError, ZoneInfoNotFoundError) as error:
        raise CandleHistoryError("MT5_CLOCK", "Check the history clock configuration.") from error
    name = request.get("symbol")
    frame = FRAMES.get(request.get("timeframe"))
    if not frame or not isinstance(name, str) or not 1 <= len(name) <= 48:
        raise CandleHistoryError("MT5_CANDLE_INPUT", "Invalid symbol or timeframe.")
    code, seconds = frame
    info = mt5.symbol_info(name)
    probe = request.get("from") is None
    data = {"historyVersion": 2, "symbol": name, "timeframe": request["timeframe"], "clock": clock}
    if probe:
        data["symbols"] = sorted({item.name for item in mt5.symbols_get() or () if len(item.name) <= 48})
    if info is None or info.name != name:
        if probe:
            return {**data, "spec": None}
        raise CandleHistoryError("MT5_SYMBOL_UNAVAILABLE", "Choose an exact broker symbol.")
    if not info.visible and not mt5.symbol_select(name, True):
        raise CandleHistoryError("MT5_SYMBOL_UNAVAILABLE", "Show the symbol in Market Watch.")
    if probe:
        spec = {key: getattr(info, prop, None) for key, prop in FIELDS.items()}
        spec.update(accountCurrency=account.currency, leverage=account.leverage,
                    quoteCurrency=info.currency_profit, sessions=config.get("sessions", {}).get(name))
        # Position zero may be a forming bar. Probe the selected period boundaries separately.
        tick = mt5.symbol_info_tick(name)
        latest = mt5.copy_rates_from_pos(name, code, 1, 1)
        first = mt5.copy_rates_from(name, code, parse_datetime(request["start"]).astimezone(zone).replace(tzinfo=timezone.utc), 1)
        def rate_time(rows):
            return stamp(from_terminal(rows[0]["time"], zone)) if rows is not None and len(rows) else None
        return {**data, "spec": spec, "first": rate_time(first), "last": rate_time(latest),
                "serverTick": stamp(from_terminal(tick.time, zone)) if tick and tick.time else None}
    start, end = parse_datetime(request["from"]), parse_datetime(request["to"])
    if not start < end <= start + timedelta(seconds=seconds * 2048):
        raise CandleHistoryError("MT5_CANDLE_INPUT", "Invalid history chunk.")
    def terminal_time(value):
        return value.astimezone(zone).replace(tzinfo=timezone.utc)
    rates = mt5.copy_rates_range(name, code, terminal_time(start), terminal_time(end) - timedelta(seconds=1))
    if rates is None:
        raise CandleHistoryError("MT5_CANDLE_HISTORY_FAILED", "History is unavailable.")
    now = datetime.now(timezone.utc)
    candles = []
    for row in rates:
        opening = from_terminal(row["time"], zone)
        closing = from_terminal(int(row["time"]) + seconds, zone)
        if opening < start or opening >= end or closing > now:
            continue
        prices = {field: float(row[field]) for field in ("open", "high", "low", "close")}
        if not all(math.isfinite(x) and x > 0 for x in prices.values()):
            raise CandleHistoryError("MT5_INVALID_RESPONSE", "Invalid price.")
        candles.append({**prices, "time": stamp(opening), "closeAt": stamp(closing),
                        "volume": int(row["tick_volume"]), "realVolume": int(row["real_volume"]),
                        "spreadPoints": int(row["spread"])})
    return {**data, "candles": candles}
