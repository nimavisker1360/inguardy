def collect_symbol_infos(mt5, *collections):
    names = {
        str(item.symbol).strip()
        for collection in collections
        for item in collection
        if getattr(item, "symbol", None) and str(item.symbol).strip()
    }
    return [info for name in sorted(names) for info in [mt5.symbol_info(name)] if info is not None]


def reconcile_position_history(mt5, position_ids, positions):
    """Recover missing exits by stable position ID, independent of the cursor."""
    open_ids = {str(getattr(p, "identifier", 0) or p.ticket) for p in positions}
    missing_ids = sorted({str(value) for value in position_ids} - open_ids)
    deals = {}
    orders = {}
    for position_id in missing_ids:
        if not position_id.isdigit() or int(position_id) <= 0:
            raise ValueError("Invalid reconciliation position ID")
        position_deals = mt5.history_deals_get(position=int(position_id))
        position_orders = mt5.history_orders_get(position=int(position_id))
        if position_deals is None or position_orders is None:
            raise RuntimeError(f"Could not reconcile position {position_id}")
        for deal in position_deals:
            deals[str(deal.ticket)] = deal
        for order in position_orders:
            orders[str(order.ticket)] = order
    return list(deals.values()), list(orders.values()), missing_ids
