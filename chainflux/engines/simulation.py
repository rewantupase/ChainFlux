"""Monte Carlo disruption simulation over the next 12 weeks.

Every scenario is run beside a baseline that shares the same random demand and
lead times, so the difference between them is the effect of the disruption and
not of luck.
"""

from dataclasses import dataclass
from threading import Lock

import numpy as np

from chainflux.data.novamart import Dataset
from chainflux.engines.forecasting import HORIZON, location_forecast
from chainflux.engines.inventory import analyse_inventory
from chainflux.engines.suppliers import score_suppliers

RUNS = 400
START_WEEK = 1
DURATIONS = (2, 4, 6)
SURGE = 0.4
PIPELINE = 40


@dataclass(frozen=True, slots=True)
class Scenario:
    id: str
    kind: str  # supplier, port, warehouse or surge
    target: str | None
    name: str
    description: str
    response: str


@dataclass(frozen=True, slots=True)
class Impact:
    id: str
    lost_revenue: float


@dataclass(frozen=True, slots=True)
class SimulationResult:
    scenario: Scenario
    weeks: int
    mitigated: bool
    baseline_fill: tuple[float, ...]
    scenario_fill: tuple[float, ...]
    baseline_service: float
    scenario_service: float
    added_loss_low: float
    added_loss_median: float
    added_loss_high: float
    units_lost: float
    recovery_week: int | None
    products: tuple[Impact, ...]
    warehouses: tuple[Impact, ...]
    exposed_products: tuple[str, ...]


def list_scenarios(data: Dataset) -> list[Scenario]:
    items = [
        Scenario(
            f"supplier.{s.id}",
            "supplier",
            s.id,
            f"{s.name} stops shipping",
            f"No deliveries leave {s.city}. Open orders wait until the supplier restarts.",
            "Reorder what is stuck, and all new orders, from the second supplier.",
        )
        for s in data.suppliers
    ]
    items.append(
        Scenario(
            "port",
            "port",
            None,
            "Port congestion",
            "Every imported shipment is held for the length of the disruption.",
            "Move affected orders to domestic suppliers where one is contracted.",
        )
    )
    items.extend(
        Scenario(
            f"warehouse.{w.id}",
            "warehouse",
            w.id,
            f"{w.name} warehouse closed",
            "The site cannot ship or receive. Its stock is locked in.",
            "Send its customers' orders to the other warehouses.",
        )
        for w in data.warehouses
    )
    items.append(
        Scenario(
            "surge",
            "surge",
            None,
            "Demand surge of 40%",
            "Demand rises 40% for every product, and the forecast does not see it coming.",
            "Raise order-up-to levels by the surge as soon as it starts.",
        )
    )
    return items


class _World:
    """Arrays shared by the baseline and disrupted runs."""

    def __init__(self, data: Dataset, seed: int) -> None:
        self.data = data
        self.lines = analyse_inventory(data, 95)
        self.index = {(x.product_id, x.warehouse_id): i for i, x in enumerate(self.lines)}
        self.price = np.array([data.product(x.product_id).price for x in self.lines], dtype=float)
        scores = {s.supplier_id: s for s in score_suppliers(data)}
        rng = np.random.default_rng(seed)
        count = len(self.lines)
        self.demand = np.zeros((RUNS, count, HORIZON))
        for i, line in enumerate(self.lines):
            forecast = location_forecast(data, line.product_id, line.warehouse_id)
            noise = rng.normal(0, forecast.weekly_sigma, (RUNS, HORIZON))
            self.demand[:, i, :] = np.maximum(0, np.array(forecast.mean) + noise)
        shock = rng.normal(0, 1, (RUNS, count, HORIZON))

        def lead_times(supplier_ids: list[str]) -> np.ndarray:
            mean = np.array([scores[s].lead_time_mean for s in supplier_ids])[None, :, None]
            spread = np.array([scores[s].lead_time_sd for s in supplier_ids])[None, :, None]
            return np.maximum(1, np.ceil((mean + spread * shock) / 7)).astype(int)

        self.primary = [x.supplier_id for x in self.lines]
        self.alternate = [
            next(
                (
                    o.supplier_id
                    for o in data.offers_for(x.product_id)
                    if o.supplier_id != x.supplier_id
                ),
                x.supplier_id,
            )
            for x in self.lines
        ]
        self.lead_primary = lead_times(self.primary)
        self.lead_alternate = lead_times(self.alternate)
        # Open orders: (line, supplier, arrival week per run, quantity)
        self.open: list[tuple[int, str, np.ndarray, int]] = []
        for order in data.orders:
            if order.received is not None:
                continue
            score = scores[order.supplier_id]
            days = (order.promised - data.as_of).days + score.average_delay_days
            late = rng.normal(days, score.lead_time_sd, RUNS)
            week = np.clip(np.ceil(late / 7), 0, HORIZON).astype(int)
            line = self.index[(order.product_id, order.warehouse_id)]
            self.open.append((line, order.supplier_id, week, order.quantity))
        self.baseline = _run(self, None, 0, False)


_WORLDS: dict[int, _World] = {}
_LOCK = Lock()


def _world(data: Dataset) -> _World:
    with _LOCK:
        if id(data) not in _WORLDS:
            _WORLDS[id(data)] = _World(data, seed=7)
        return _WORLDS[id(data)]


def _held_suppliers(data: Dataset, scenario: Scenario | None) -> set[str]:
    if scenario is None:
        return set()
    if scenario.kind == "supplier" and scenario.target:
        return {scenario.target}
    if scenario.kind == "port":
        return {s.id for s in data.suppliers if s.imported}
    return set()


def _run(
    world: _World, scenario: Scenario | None, weeks: int, mitigated: bool
) -> tuple[np.ndarray, np.ndarray]:
    """Return (demand, sales), each shaped runs x lines x weeks."""
    data, lines = world.data, world.lines
    count = len(lines)
    end = START_WEEK + weeks
    held = _held_suppliers(data, scenario)
    demand = world.demand.copy()
    closed = np.zeros(count, dtype=bool)
    target = np.tile(np.array([x.order_up_to for x in lines], dtype=float), (HORIZON, 1))
    trigger = np.tile(np.array([x.reorder_point for x in lines], dtype=float), (HORIZON, 1))

    if scenario and scenario.kind == "surge":
        demand[:, :, START_WEEK:end] *= 1 + SURGE
        if mitigated:
            target[START_WEEK:end] *= 1 + SURGE
            trigger[START_WEEK:end] *= 1 + SURGE
    if scenario and scenario.kind == "warehouse":
        closed = np.array([x.warehouse_id == scenario.target for x in lines])

    original = demand.copy()
    diverted = np.zeros_like(demand)
    if closed.any() and mitigated:
        shares = {w.id: w.share for w in data.warehouses if w.id != scenario.target}
        for i, line in enumerate(lines):
            if not closed[i]:
                source = world.index[(line.product_id, scenario.target)]
                share = shares[line.warehouse_id] / sum(shares.values())
                diverted[:, i, START_WEEK:end] = original[:, source, START_WEEK:end] * share

    stock = np.tile(np.array([x.on_hand for x in lines], dtype=float), (RUNS, 1))
    arrivals = np.zeros((RUNS, count, HORIZON + PIPELINE))
    # Units the planner no longer counts on because they are stuck at a held supplier.
    ignored = np.zeros((RUNS, count, HORIZON + PIPELINE))
    runs = np.arange(RUNS)
    for line, supplier_id, week, quantity in world.open:
        arrive = week.copy()
        if supplier_id in held:
            stuck = (week >= START_WEEK) & (week < end)
            arrive = np.where(stuck, week + weeks, week)
            if mitigated:
                ignored[runs[stuck], line, arrive[stuck]] += quantity
        arrivals[runs, line, arrive] += quantity

    primary_held = np.array([s in held for s in world.primary])
    alternate_free = np.array(
        [a not in held and a != p for a, p in zip(world.alternate, world.primary, strict=True)]
    )
    sales = np.zeros_like(demand)
    grid = np.broadcast_to(np.arange(count), (RUNS, count))
    run_grid = np.broadcast_to(runs[:, None], (RUNS, count))
    for week in range(HORIZON):
        active = scenario is not None and START_WEEK <= week < end
        shut = closed & active
        if shut.any():
            # The dock is closed, so receipts wait for the site to reopen.
            arrivals[:, shut, end] += arrivals[:, shut, week]
            arrivals[:, shut, week] = 0
        stock += arrivals[:, :, week]
        available = np.where(shut, 0.0, stock)
        own = np.minimum(demand[:, :, week], available)
        extra = np.minimum(diverted[:, :, week], available - own)
        stock -= own + extra
        sales[:, :, week] += own
        if extra.any():
            # Credit rerouted sales to the closed site whose customers they serve.
            for i, line in enumerate(lines):
                if not closed[i]:
                    source = world.index[(line.product_id, scenario.target)]
                    sales[:, source, week] += extra[:, i]

        inbound = arrivals[:, :, week + 1 :].sum(axis=2)
        if active:
            inbound = inbound - ignored[:, :, week + 1 :].sum(axis=2)
        position = stock + inbound
        order = np.where(position < trigger[week], target[week] - position, 0.0)
        order[:, shut] = 0
        lead = world.lead_primary[:, :, week]
        if active and primary_held.any():
            waiting = lead + (end - week)
            switch = primary_held & alternate_free & mitigated
            lead = np.where(primary_held, waiting, lead)
            lead = np.where(switch, world.lead_alternate[:, :, week], lead)
        arrivals[run_grid, grid, np.minimum(week + lead, HORIZON + PIPELINE - 1)] += order
    return original, sales


def exposed_products(data: Dataset, scenario: Scenario) -> tuple[str, ...]:
    """Products whose incumbent supplier is disrupted, or all for site-wide events."""
    held = _held_suppliers(data, scenario)
    if not held:
        return tuple(p.id for p in data.products)
    return tuple(p.id for p in data.products if data.offers_for(p.id)[0].supplier_id in held)


def simulate(
    data: Dataset, scenario: Scenario, *, weeks: int = 4, mitigated: bool = False
) -> SimulationResult:
    if not 1 <= weeks <= HORIZON - START_WEEK - 1:
        raise ValueError("weeks is outside the simulated horizon")
    world = _world(data)
    base_demand, base_sales = world.baseline
    demand, sales = _run(world, scenario, weeks, mitigated)
    price = world.price[None, :, None]
    base_lost = (base_demand - base_sales) * price
    lost = (demand - sales) * price
    added = (lost - base_lost).sum(axis=(1, 2))
    base_fill = base_sales.sum(axis=(0, 1)) / base_demand.sum(axis=(0, 1))
    fill = sales.sum(axis=(0, 1)) / demand.sum(axis=(0, 1))

    # First week from which service stays within one point of the baseline.
    behind = [w for w in range(START_WEEK, HORIZON) if base_fill[w] - fill[w] > 0.01]
    recovery: int | None = START_WEEK if not behind else behind[-1] + 1
    if recovery is not None and recovery >= HORIZON:
        recovery = None

    by_line = (lost - base_lost).sum(axis=2).mean(axis=0)

    def group(attribute: str) -> tuple[Impact, ...]:
        totals: dict[str, float] = {}
        for line, value in zip(world.lines, by_line, strict=True):
            key = getattr(line, attribute)
            totals[key] = totals.get(key, 0.0) + float(value)
        ranked = sorted(totals.items(), key=lambda item: item[1], reverse=True)
        return tuple(Impact(key, value) for key, value in ranked if value > 0.5)

    low, median, high = (float(x) for x in np.percentile(added, [10, 50, 90]))
    return SimulationResult(
        scenario=scenario,
        weeks=weeks,
        mitigated=mitigated,
        baseline_fill=tuple(float(x) for x in base_fill),
        scenario_fill=tuple(float(x) for x in fill),
        baseline_service=float(base_sales.sum() / base_demand.sum()),
        scenario_service=float(sales.sum() / demand.sum()),
        added_loss_low=low,
        added_loss_median=median,
        added_loss_high=high,
        units_lost=float(((demand - sales) - (base_demand - base_sales)).sum(axis=(1, 2)).mean()),
        recovery_week=recovery,
        products=group("product_id"),
        warehouses=group("warehouse_id"),
        exposed_products=exposed_products(data, scenario),
    )


__all__ = ["DURATIONS", "SimulationResult", "list_scenarios", "simulate"]
