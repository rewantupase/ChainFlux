"""Read endpoints for the analytical engines."""

from datetime import timedelta
from functools import lru_cache
from threading import Lock
from typing import Annotated, Literal

from fastapi import APIRouter, Query

from chainflux.api.deps import DatasetDep
from chainflux.api.errors import AppError
from chainflux.api.schemas import platform as out
from chainflux.data.novamart import Dataset, load_novamart
from chainflux.domain.workspace import NOVA_MART
from chainflux.engines.briefs import build_briefs
from chainflux.engines.forecasting import location_forecast, product_forecast
from chainflux.engines.inventory import SERVICE_LEVELS, analyse_inventory
from chainflux.engines.money import rupees
from chainflux.engines.procurement import PRIORITIES, budget_steps, plan_purchases
from chainflux.engines.simulation import (
    DURATIONS,
    RUNS,
    START_WEEK,
    SimulationResult,
    list_scenarios,
    simulate,
)
from chainflux.engines.suppliers import network_on_time, score_suppliers

router = APIRouter(prefix="/api", tags=["platform"])
Priority = Literal["cost", "balanced", "reliability"]
ServiceLevel = Annotated[int, Query(ge=50, le=99)]


@router.get("/catalog", response_model=out.CatalogOut)
def catalog(data: DatasetDep) -> dict[str, object]:
    return {
        "as_of": data.as_of,
        "workspace": NOVA_MART,
        "products": data.products,
        "warehouses": data.warehouses,
        "suppliers": data.suppliers,
        "scenarios": list_scenarios(data),
        "service_levels": SERVICE_LEVELS,
        "budgets": budget_steps(data),
        "priorities": list(PRIORITIES),
        "durations": DURATIONS,
    }


@router.get("/overview", response_model=out.OverviewOut)
def overview(data: DatasetDep) -> dict[str, object]:
    stock = analyse_inventory(data, 95)
    products = data.products
    totals = {p.id: data.total_demand(p.id) for p in products}
    history = [sum(p.price * totals[p.id][week] for p in products) for week in range(-52, 0)]
    # The 12 forecast weeks line up with weeks 52 to 41 before them.
    last_year = history[:12]
    forecasts = {p.id: product_forecast(data, p.id) for p in products}
    ahead = [sum(p.price * forecasts[p.id].mean[week] for p in products) for week in range(12)]
    counts = {"critical": 0, "reorder": 0, "healthy": 0, "excess": 0}
    for line in stock:
        counts[line.status] += 1
    return {
        "as_of": data.as_of,
        "forecast_revenue": sum(ahead[:4]),
        "forecast_revenue_change": sum(ahead[:4]) / sum(last_year[:4]) - 1,
        "stock_value": sum(x.value for x in stock),
        "lines_at_risk": counts["critical"],
        "lines_total": len(stock),
        "on_time_rate": network_on_time(data),
        "replenishment_cost": _replenishment_cost(data, 95),
        "history_start": data.as_of - timedelta(weeks=52),
        "revenue_history": history,
        "revenue_last_year": last_year,
        "revenue_forecast": ahead,
        "status_counts": counts,
        "alerts": _alerts(data),
    }


def _replenishment_cost(data: Dataset, service_level: int) -> float:
    return sum(
        x.suggested_quantity * data.product(x.product_id).unit_cost
        for x in analyse_inventory(data, service_level)
    )


def _alerts(data: Dataset) -> list[out.AlertOut]:
    alerts = []
    critical = [x for x in analyse_inventory(data, 95) if x.status == "critical"]
    critical.sort(key=lambda x: x.weekly_demand * data.product(x.product_id).price, reverse=True)
    for line in critical:
        alerts.append(
            out.AlertOut(
                id=f"stock.{line.product_id}.{line.warehouse_id}",
                level="critical",
                title=f"{data.product(line.product_id).name}, "
                f"{data.warehouse(line.warehouse_id).name}",
                detail=f"{line.days_of_cover:.0f} days of stock, "
                f"{line.restock_days:.0f} days to restock",
                section="inventory-intelligence",
            )
        )
    for score in score_suppliers(data):
        if score.overdue_orders:
            plural = "" if score.overdue_orders == 1 else "s"
            alerts.append(
                out.AlertOut(
                    id=f"overdue.{score.supplier_id}",
                    level="warning",
                    title=data.supplier(score.supplier_id).name,
                    detail=f"{score.overdue_orders} open order{plural} past the promised date",
                    section="supplier-intelligence",
                )
            )
    excess = [x for x in analyse_inventory(data, 95) if x.status == "excess"]
    if excess:
        alerts.append(
            out.AlertOut(
                id="excess",
                level="info",
                title="Excess stock",
                detail=f"{len(excess)} stock lines worth {rupees(sum(x.value for x in excess))} "
                "hold over 90 days of cover",
                section="inventory-intelligence",
            )
        )
    return alerts


@router.get("/demand", response_model=list[out.DemandSummaryOut])
def demand(data: DatasetDep) -> list[dict[str, object]]:
    rows = []
    for product in data.products:
        series = data.total_demand(product.id)
        forecast = product_forecast(data, product.id)
        ahead = sum(forecast.mean[:4])
        rows.append(
            {
                "product_id": product.id,
                "model_name": forecast.model_name,
                "wape": forecast.test_wape,
                "next_four_weeks": ahead,
                "change_on_last_year": ahead / sum(series[-52:-48]) - 1,
                "recent": series[-26:],
            }
        )
    return rows


@router.get("/demand/{product_id}", response_model=out.ForecastOut)
def demand_detail(data: DatasetDep, product_id: str, warehouse: str = "all") -> dict[str, object]:
    if product_id not in {p.id for p in data.products}:
        raise AppError("Unknown product", status_code=404, code="not_found")
    if warehouse == "all":
        series, forecast = data.total_demand(product_id), product_forecast(data, product_id)
    elif warehouse in {w.id for w in data.warehouses}:
        series = data.demand[(product_id, warehouse)]
        forecast = location_forecast(data, product_id, warehouse)
    else:
        raise AppError("Unknown warehouse", status_code=404, code="not_found")
    return {
        "product_id": product_id,
        "warehouse_id": warehouse,
        "model_id": forecast.model_id,
        "model_name": forecast.model_name,
        "test_wape": forecast.test_wape,
        "test_bias": forecast.test_bias,
        "history_start": data.as_of - timedelta(weeks=52),
        "history": series[-52:],
        "last_year": series[-52:-40],
        "mean": forecast.mean,
        "low": forecast.low,
        "high": forecast.high,
        "scores": forecast.scores,
    }


@router.get("/inventory", response_model=out.InventoryOut)
def inventory(data: DatasetDep, service_level: ServiceLevel = 95) -> dict[str, object]:
    lines = analyse_inventory(data, service_level)
    return {
        "service_level": service_level,
        "total_value": sum(x.value for x in lines),
        "replenishment_cost": _replenishment_cost(data, service_level),
        "lines": lines,
    }


@router.get("/suppliers", response_model=out.SuppliersOut)
def suppliers(data: DatasetDep) -> out.SuppliersOut:
    rows = []
    for score in score_suppliers(data):
        fields = {name: getattr(score, name) for name in score.__dataclass_fields__}
        fields["quarters"] = [
            {"label": label, "on_time_rate": rate} for label, rate in score.quarters
        ]
        fields["products"] = [
            p.id for p in data.products if data.offers_for(p.id)[0].supplier_id == score.supplier_id
        ]
        rows.append(out.SupplierScoreOut.model_validate(fields))
    return out.SuppliersOut(on_time_rate=network_on_time(data), suppliers=rows)


@router.get("/procurement", response_model=out.PlanOut)
def procurement(
    data: DatasetDep,
    budget: Annotated[int, Query(ge=0, le=10**11)],
    service_level: ServiceLevel = 95,
    priority: Priority = "balanced",
) -> dict[str, object]:
    plan = plan_purchases(data, budget=budget, service_level=service_level, priority=priority)
    return {
        "status": plan.status,
        "budget": budget,
        "service_level": service_level,
        "priority": priority,
        "minimum_budget": plan.minimum_budget,
        "total_cost": plan.total_cost,
        "revenue_covered": plan.revenue_covered,
        "revenue_needed": plan.revenue_needed,
        "lines": plan.lines,
        "needs": [
            {
                "product_id": x.product_id,
                "quantity": x.quantity,
                "short": plan.short.get(x.product_id, 0),
            }
            for x in plan.needs
        ],
    }


@router.get("/inbound", response_model=list[out.InboundOut])
def inbound(data: DatasetDep) -> list[dict[str, object]]:
    delays = {s.supplier_id: s.average_delay_days for s in score_suppliers(data)}
    rows = [
        {
            "id": order.id,
            "product_id": order.product_id,
            "supplier_id": order.supplier_id,
            "warehouse_id": order.warehouse_id,
            "quantity": order.quantity,
            "ordered": order.ordered,
            "promised": order.promised,
            "expected": max(
                data.as_of, order.promised + timedelta(days=round(delays[order.supplier_id]))
            ),
            "overdue": order.promised < data.as_of,
        }
        for order in data.orders
        if order.received is None
    ]
    return sorted(rows, key=lambda row: (row["expected"], row["id"]))


def _run_out(result: SimulationResult) -> dict[str, object]:
    return {
        "service": result.scenario_service,
        "fill": result.scenario_fill,
        "added_loss_low": result.added_loss_low,
        "added_loss_median": result.added_loss_median,
        "added_loss_high": result.added_loss_high,
        "units_lost": result.units_lost,
        "recovery_week": result.recovery_week,
        "products": result.products[:6],
        "warehouses": result.warehouses,
    }


@router.get("/simulation", response_model=out.SimulationOut)
def simulation(
    data: DatasetDep, scenario: str, weeks: Annotated[int, Query(ge=1, le=8)] = 4
) -> dict[str, object]:
    chosen = next((s for s in list_scenarios(data) if s.id == scenario), None)
    if chosen is None:
        raise AppError("Unknown scenario", status_code=404, code="not_found")
    without = simulate(data, chosen, weeks=weeks)
    response = simulate(data, chosen, weeks=weeks, mitigated=True)
    return {
        "scenario": chosen,
        "weeks": weeks,
        "start_week": START_WEEK,
        "runs": RUNS,
        "baseline_service": without.baseline_service,
        "baseline_fill": without.baseline_fill,
        "exposed_products": without.exposed_products,
        "without_response": _run_out(without),
        "with_response": _run_out(response),
    }


_BRIEFS_LOCK = Lock()


@lru_cache(maxsize=1)
def _novamart_briefs() -> list[out.BriefOut]:
    return [out.BriefOut.model_validate(item) for item in build_briefs(load_novamart())]


@router.get("/briefs", response_model=list[out.BriefOut])
def briefs() -> list[out.BriefOut]:
    # Briefs run many simulations, so simultaneous first requests share one build.
    with _BRIEFS_LOCK:
        return _novamart_briefs()
