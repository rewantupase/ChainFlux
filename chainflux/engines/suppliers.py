"""Supplier delivery performance measured from purchase orders."""

import math
from dataclasses import dataclass
from datetime import date

from chainflux.data.novamart import Dataset, PurchaseOrder

WINDOW_DAYS = 365
GRACE_DAYS = 2  # a receipt within two days of the promise counts as on time
PRIOR_ORDERS = 6  # weight of the network average when a supplier has few orders


@dataclass(frozen=True, slots=True)
class SupplierScore:
    supplier_id: str
    orders: int
    on_time_rate: float
    delay_risk: float
    average_delay_days: float
    lead_time_mean: float
    lead_time_sd: float
    fill_rate: float
    defect_rate: float
    spend: float
    spend_share: float
    score: float
    tier: str
    trend: float
    open_orders: int
    overdue_orders: int
    quarters: tuple[tuple[str, float], ...]


def _on_time(orders: list[PurchaseOrder]) -> float:
    good = sum(1 for o in orders if o.received and (o.received - o.promised).days <= GRACE_DAYS)
    return good / len(orders) if orders else 0.0


def _quarters_back(as_of: date, count: int) -> list[tuple[int, int]]:
    year, quarter = as_of.year, (as_of.month - 1) // 3 + 1
    result = []
    for _ in range(count):
        result.append((year, quarter))
        quarter -= 1
        if quarter == 0:
            year, quarter = year - 1, 4
    return result[::-1]


def tier_for(score: float) -> str:
    return "strong" if score >= 75 else "watch" if score >= 55 else "at_risk"


def score_suppliers(data: Dataset) -> list[SupplierScore]:
    recent = [
        o
        for o in data.orders
        if o.received is not None and 0 <= (data.as_of - o.received).days <= WINDOW_DAYS
    ]
    network_rate = _on_time(recent)
    price = {(o.product_id, o.supplier_id): o.unit_cost for o in data.offers}

    def spend_of(orders: list[PurchaseOrder]) -> float:
        return sum(price[(o.product_id, o.supplier_id)] * o.quantity_received for o in orders)

    total_spend = spend_of(recent)
    results = []
    for supplier in data.suppliers:
        rows = [o for o in recent if o.supplier_id == supplier.id]
        if not rows:
            continue
        delays = [(o.received - o.promised).days for o in rows if o.received]
        leads = [(o.received - o.ordered).days for o in rows if o.received]
        lead_mean = sum(leads) / len(leads)
        lead_sd = math.sqrt(sum((x - lead_mean) ** 2 for x in leads) / max(1, len(leads) - 1))
        on_time = _on_time(rows)
        risk = 1 - (on_time * len(rows) + network_rate * PRIOR_ORDERS) / (len(rows) + PRIOR_ORDERS)
        fill = sum(o.quantity_received for o in rows) / sum(o.quantity for o in rows)
        defects = sum(o.quantity_defective for o in rows) / sum(o.quantity_received for o in rows)
        # 50 points delivery, 20 fill, 20 quality, 10 lead-time consistency.
        score = (
            50 * on_time
            + 20 * max(0.0, 1 - (1 - fill) / 0.10)
            + 20 * max(0.0, 1 - defects / 0.03)
            + 10 * max(0.0, 1 - lead_sd / 10)
        )
        half = [o for o in rows if o.received and (data.as_of - o.received).days <= 182]
        earlier = [o for o in rows if o.received and (data.as_of - o.received).days > 182]
        history = [o for o in data.orders if o.supplier_id == supplier.id and o.received]
        quarters = []
        for year, quarter in _quarters_back(data.as_of, 6):
            subset = [
                o
                for o in history
                if o.received
                and (o.received.year, (o.received.month - 1) // 3 + 1) == (year, quarter)
            ]
            if subset:
                quarters.append((f"Q{quarter} {year}", _on_time(subset)))
        opened = [o for o in data.orders if o.supplier_id == supplier.id and o.received is None]
        spend = spend_of(rows)
        results.append(
            SupplierScore(
                supplier_id=supplier.id,
                orders=len(rows),
                on_time_rate=on_time,
                delay_risk=risk,
                average_delay_days=sum(delays) / len(delays),
                lead_time_mean=lead_mean,
                lead_time_sd=lead_sd,
                fill_rate=fill,
                defect_rate=defects,
                spend=spend,
                spend_share=spend / total_spend if total_spend else 0.0,
                score=score,
                tier=tier_for(score),
                trend=_on_time(half) - _on_time(earlier) if half and earlier else 0.0,
                open_orders=len(opened),
                overdue_orders=sum(1 for o in opened if o.promised < data.as_of),
                quarters=tuple(quarters),
            )
        )
    return sorted(results, key=lambda item: item.score, reverse=True)


def network_on_time(data: Dataset) -> float:
    return _on_time(
        [o for o in data.orders if o.received and (data.as_of - o.received).days <= WINDOW_DAYS]
    )
