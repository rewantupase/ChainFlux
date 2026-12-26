"""Stock position, safety stock and replenishment for every product and warehouse."""

import math
from dataclasses import dataclass
from functools import lru_cache
from statistics import NormalDist

from chainflux.data.novamart import Dataset
from chainflux.engines.forecasting import location_forecast
from chainflux.engines.suppliers import score_suppliers

REVIEW_WEEKS = 1
SERVICE_LEVELS = (90, 95, 98, 99)
EXCESS_COVER_DAYS = 90


@dataclass(frozen=True, slots=True)
class StockLine:
    product_id: str
    warehouse_id: str
    supplier_id: str
    on_hand: int
    on_order: int
    position: int
    weekly_demand: float
    demand_sigma: float
    lead_time_days: float
    safety_stock: int
    reorder_point: int
    order_up_to: int
    days_of_cover: float
    stockout_risk: float
    suggested_quantity: int
    status: str
    value: float
    abc: str

    @property
    def restock_days(self) -> float:
        """Average time to get stock in: the weekly review plus the lead time."""
        return self.lead_time_days + REVIEW_WEEKS * 7


def safety_stock(z: float, lead_weeks: float, demand: float, sigma: float, lead_sd: float) -> float:
    """Standard formula with both demand and lead-time uncertainty (weeks)."""
    return z * math.sqrt(lead_weeks * sigma**2 + (demand * lead_sd) ** 2)


def abc_classes(data: Dataset) -> dict[str, str]:
    """A = first 70% of trailing-year revenue, B = next 20%, C = the rest."""
    revenue = {p.id: p.price * sum(data.total_demand(p.id)[-52:]) for p in data.products}
    total = sum(revenue.values())
    classes, running = {}, 0.0
    for product_id in sorted(revenue, key=lambda key: revenue[key], reverse=True):
        share = running / total
        classes[product_id] = "A" if share < 0.7 else "B" if share < 0.9 else "C"
        running += revenue[product_id]
    return classes


def mean_over(weekly: tuple[float, ...], weeks: float) -> float:
    """Total forecast over a fractional number of weeks."""
    whole = min(int(weeks), len(weekly))
    total = sum(weekly[:whole])
    if whole < len(weekly):
        total += weekly[whole] * (weeks - whole)
    else:
        total += weekly[-1] * (weeks - whole)
    return total


def analyse_inventory(data: Dataset, service_level: int = 95) -> list[StockLine]:
    return list(_analyse(service_level, _Key(data)))


class _Key:
    """Hash a dataset by identity so results can be cached."""

    def __init__(self, data: Dataset) -> None:
        self.data = data

    def __hash__(self) -> int:
        return id(self.data)

    def __eq__(self, other: object) -> bool:
        return isinstance(other, _Key) and other.data is self.data


@lru_cache(maxsize=16)
def _analyse(service_level: int, key: _Key) -> tuple[StockLine, ...]:
    data = key.data
    if not 50 <= service_level < 100:
        raise ValueError("service_level must be from 50 to 99")
    z = NormalDist().inv_cdf(service_level / 100)
    scores = {item.supplier_id: item for item in score_suppliers(data)}
    classes = abc_classes(data)
    open_quantity: dict[tuple[str, str], int] = {}
    for order in data.orders:
        if order.received is None:
            slot = (order.product_id, order.warehouse_id)
            open_quantity[slot] = open_quantity.get(slot, 0) + order.quantity

    lines = []
    for (product_id, warehouse_id), on_hand in data.on_hand.items():
        product = data.product(product_id)
        supplier_id = data.offers_for(product_id)[0].supplier_id
        supplier = scores[supplier_id]
        forecast = location_forecast(data, product_id, warehouse_id)
        lead_weeks = supplier.lead_time_mean / 7
        lead_sd = supplier.lead_time_sd / 7
        protection = lead_weeks + REVIEW_WEEKS
        lead_demand = mean_over(forecast.mean, lead_weeks)
        weekly = mean_over(forecast.mean, protection) / protection
        safety = safety_stock(z, protection, weekly, forecast.weekly_sigma, lead_sd)
        reorder = lead_demand + weekly * REVIEW_WEEKS + safety
        target = reorder + weekly * 4
        on_order = open_quantity.get((product_id, warehouse_id), 0)
        position = on_hand + on_order
        spread = safety / z if z else 1.0
        expected = lead_demand + weekly * REVIEW_WEEKS
        risk = 1 - NormalDist(expected, max(spread, 1e-6)).cdf(position)
        quantity = 0
        if position < reorder:
            quantity = math.ceil((target - position) / product.pack_size) * product.pack_size
        cover = on_hand / weekly * 7 if weekly else 999.0
        if position < expected:
            status = "critical"
        elif position < reorder:
            status = "reorder"
        elif cover > EXCESS_COVER_DAYS:
            status = "excess"
        else:
            status = "healthy"
        lines.append(
            StockLine(
                product_id=product_id,
                warehouse_id=warehouse_id,
                supplier_id=supplier_id,
                on_hand=on_hand,
                on_order=on_order,
                position=position,
                weekly_demand=weekly,
                demand_sigma=forecast.weekly_sigma,
                lead_time_days=supplier.lead_time_mean,
                safety_stock=math.ceil(safety),
                reorder_point=math.ceil(reorder),
                order_up_to=math.ceil(target),
                days_of_cover=cover,
                stockout_risk=risk,
                suggested_quantity=quantity,
                status=status,
                value=on_hand * product.unit_cost,
                abc=classes[product_id],
            )
        )
    return tuple(lines)


__all__ = ["SERVICE_LEVELS", "StockLine", "analyse_inventory", "safety_stock"]
