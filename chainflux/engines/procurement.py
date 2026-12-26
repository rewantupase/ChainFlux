"""Purchase planning as a mixed-integer programme, solved with HiGHS.

The planner first asks whether every replenishment need can be met inside the
budget and supplier capacity. If it cannot, the result says so, reports the
smallest budget that would work, and returns the best plan the budget allows.
"""

import math
from dataclasses import dataclass

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp

from chainflux.data.novamart import Dataset, Offer
from chainflux.engines.inventory import StockLine, analyse_inventory
from chainflux.engines.suppliers import score_suppliers

PRIORITIES = {"cost": 0.0, "balanced": 0.15, "reliability": 0.6}


@dataclass(frozen=True, slots=True)
class Need:
    product_id: str
    quantity: int
    stockout_risk: float


@dataclass(frozen=True, slots=True)
class PlanLine:
    id: str
    product_id: str
    supplier_id: str
    quantity: int
    unit_cost: int
    cost: int
    delay_risk: float
    lead_time_days: float
    incumbent: bool


@dataclass(frozen=True, slots=True)
class Plan:
    status: str  # "optimal", "budget_infeasible" or "capacity_infeasible"
    minimum_budget: int | None
    total_cost: int
    lines: tuple[PlanLine, ...]
    needs: tuple[Need, ...]
    short: dict[str, int]
    revenue_covered: float
    revenue_needed: float


def replenishment_needs(lines: list[StockLine]) -> list[Need]:
    quantity: dict[str, int] = {}
    risk: dict[str, float] = {}
    for line in lines:
        if line.suggested_quantity:
            quantity[line.product_id] = quantity.get(line.product_id, 0) + line.suggested_quantity
            risk[line.product_id] = max(risk.get(line.product_id, 0.0), line.stockout_risk)
    return [Need(key, value, risk[key]) for key, value in quantity.items()]


def _solve(
    data: Dataset,
    needs: list[Need],
    offers: list[Offer],
    risk: dict[str, float],
    weight: float,
    budget: float | None,
    allow_short: bool,
) -> tuple[np.ndarray, np.ndarray] | None:
    """Return (packs per offer, units short per need), or None when infeasible."""
    n, m = len(offers), len(needs)
    pack = np.array([data.product(o.product_id).pack_size for o in offers], dtype=float)
    cost = np.array([o.unit_cost for o in offers], dtype=float) * pack
    delay = np.array([risk[o.supplier_id] for o in offers])
    capacity = {s.id: s.weekly_capacity for s in data.suppliers}

    # Variables: packs (n integers), offer used (n binaries), units short (m).
    purchase = cost * (1 + weight * delay)
    if allow_short:
        # Lost margin dominates. Purchase cost only breaks ties.
        margin = np.array(
            [
                (data.product(x.product_id).price - data.product(x.product_id).unit_cost)
                * (0.25 + x.stockout_risk)
                for x in needs
            ]
        )
        objective = np.concatenate([purchase * 1e-3, np.zeros(n), margin])
        short_cap = np.array([x.quantity for x in needs], dtype=float)
    else:
        objective = np.concatenate([purchase, np.zeros(n), np.zeros(m)])
        short_cap = np.zeros(m)

    rows, low, high = [], [], []

    def add(row: np.ndarray, lower: float, upper: float) -> None:
        rows.append(row)
        low.append(lower)
        high.append(upper)

    for j, need in enumerate(needs):
        row = np.zeros(2 * n + m)
        for i, offer in enumerate(offers):
            if offer.product_id == need.product_id:
                row[i] = pack[i]
        row[2 * n + j] = 1
        add(row, need.quantity, np.inf)
    for i, offer in enumerate(offers):
        limit = capacity[offer.supplier_id]
        minimum = np.zeros(2 * n + m)
        minimum[i], minimum[n + i] = pack[i], -offer.min_order
        add(minimum, 0, np.inf)
        used = np.zeros(2 * n + m)
        used[i], used[n + i] = pack[i], -limit
        add(used, -np.inf, 0)
    for supplier_id, limit in capacity.items():
        row = np.zeros(2 * n + m)
        for i, offer in enumerate(offers):
            if offer.supplier_id == supplier_id:
                row[i] = pack[i]
        add(row, -np.inf, limit)
    if budget is not None:
        add(np.concatenate([cost, np.zeros(n + m)]), -np.inf, budget)

    result = milp(
        objective,
        constraints=LinearConstraint(np.array(rows), np.array(low), np.array(high)),
        integrality=np.concatenate([np.ones(2 * n), np.zeros(m)]),
        bounds=Bounds(
            np.zeros(2 * n + m), np.concatenate([np.full(n, np.inf), np.ones(n), short_cap])
        ),
        options={"mip_rel_gap": 1e-6, "time_limit": 10},
    )
    if result.status == 2:  # proven infeasible
        return None
    if result.x is None:
        raise RuntimeError(f"The optimiser stopped without a plan: {result.message}")
    return np.round(result.x[:n]), result.x[2 * n :]


def plan_purchases(
    data: Dataset, *, budget: int, service_level: int = 95, priority: str = "balanced"
) -> Plan:
    weight = PRIORITIES[priority]
    needs = replenishment_needs(analyse_inventory(data, service_level))
    scores = {s.supplier_id: s for s in score_suppliers(data)}
    risk = {key: value.delay_risk for key, value in scores.items()}
    wanted = {x.product_id for x in needs}
    offers = [o for o in data.offers if o.product_id in wanted]

    def price(packs: np.ndarray) -> int:
        return int(
            sum(
                count * data.product(o.product_id).pack_size * o.unit_cost
                for count, o in zip(packs, offers, strict=True)
            )
        )

    revenue_needed = float(sum(x.quantity * data.product(x.product_id).price for x in needs))
    if not needs:
        return Plan("optimal", 0, 0, (), (), {}, 0.0, 0.0)

    cheapest = _solve(data, needs, offers, risk, 0.0, None, False)
    minimum = price(cheapest[0]) if cheapest else None
    solution = _solve(data, needs, offers, risk, weight, budget, False)
    if solution is not None:
        status = "optimal"
    else:
        status = "capacity_infeasible" if minimum is None else "budget_infeasible"
        solution = _solve(data, needs, offers, risk, weight, budget, True)
        if solution is None:
            raise RuntimeError("The relaxed purchase plan should always be feasible")

    packs, _ = solution
    lines = []
    supplied: dict[str, int] = {}
    for count, offer in zip(packs, offers, strict=True):
        quantity = int(count) * data.product(offer.product_id).pack_size
        if quantity == 0:
            continue
        supplied[offer.product_id] = supplied.get(offer.product_id, 0) + quantity
        lines.append(
            PlanLine(
                id=f"{offer.product_id}.{offer.supplier_id}",
                product_id=offer.product_id,
                supplier_id=offer.supplier_id,
                quantity=quantity,
                unit_cost=offer.unit_cost,
                cost=quantity * offer.unit_cost,
                delay_risk=risk[offer.supplier_id],
                lead_time_days=scores[offer.supplier_id].lead_time_mean,
                incumbent=data.offers_for(offer.product_id)[0].supplier_id == offer.supplier_id,
            )
        )
    short = {
        x.product_id: x.quantity - supplied.get(x.product_id, 0)
        for x in needs
        if supplied.get(x.product_id, 0) < x.quantity
    }
    covered = sum(
        min(x.quantity, supplied.get(x.product_id, 0)) * data.product(x.product_id).price
        for x in needs
    )
    return Plan(
        status=status,
        minimum_budget=minimum,
        total_cost=sum(line.cost for line in lines),
        lines=tuple(sorted(lines, key=lambda line: line.cost, reverse=True)),
        needs=tuple(needs),
        short=short,
        revenue_covered=float(covered),
        revenue_needed=revenue_needed,
    )


def budget_steps(data: Dataset) -> list[int]:
    """Round budgets that bracket what a full plan costs at a 95% service level."""
    minimum = plan_purchases(data, budget=10**12).minimum_budget or 0
    unit = 2_500_000
    return [
        max(unit, math.ceil(minimum * share / unit) * unit) for share in (0.35, 0.6, 0.8, 1.05, 1.4)
    ]
