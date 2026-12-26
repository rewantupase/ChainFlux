"""Response contracts for the analytical endpoints."""

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer

Number = Annotated[float, PlainSerializer(lambda value: round(value, 4), return_type=float)]


class Schema(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class WorkspaceOut(Schema):
    id: str
    name: str
    description: str


class ProductOut(Schema):
    id: str
    name: str
    category: str
    unit_cost: int
    price: int
    pack_size: int


class WarehouseOut(Schema):
    id: str
    name: str


class SupplierOut(Schema):
    id: str
    name: str
    city: str
    imported: bool
    contract_days: int


class ScenarioOut(Schema):
    id: str
    kind: Literal["supplier", "port", "warehouse", "surge"]
    target: str | None
    name: str
    description: str
    response: str


class CatalogOut(Schema):
    as_of: date
    workspace: WorkspaceOut
    products: list[ProductOut]
    warehouses: list[WarehouseOut]
    suppliers: list[SupplierOut]
    scenarios: list[ScenarioOut]
    service_levels: list[int]
    budgets: list[int]
    priorities: list[str]
    durations: list[int]


class DemandSummaryOut(Schema):
    product_id: str
    model_name: str
    wape: Number
    next_four_weeks: Number
    change_on_last_year: Number
    recent: list[int]


class ModelScoreOut(Schema):
    id: str
    name: str
    validation_wape: Number
    test_wape: Number


class ForecastOut(Schema):
    product_id: str
    warehouse_id: str
    model_id: str
    model_name: str
    test_wape: Number
    test_bias: Number
    history_start: date
    history: list[int]
    last_year: list[int]
    mean: list[Number]
    low: list[Number]
    high: list[Number]
    scores: list[ModelScoreOut]


class StockLineOut(Schema):
    product_id: str
    warehouse_id: str
    supplier_id: str
    on_hand: int
    on_order: int
    weekly_demand: Number
    lead_time_days: Number
    restock_days: Number
    safety_stock: int
    reorder_point: int
    order_up_to: int
    days_of_cover: Number
    stockout_risk: Number
    suggested_quantity: int
    status: Literal["critical", "reorder", "healthy", "excess"]
    value: Number
    abc: Literal["A", "B", "C"]


class InventoryOut(Schema):
    service_level: int
    total_value: Number
    replenishment_cost: Number
    lines: list[StockLineOut]


class QuarterOut(Schema):
    label: str
    on_time_rate: Number


class SupplierScoreOut(Schema):
    supplier_id: str
    orders: int
    on_time_rate: Number
    delay_risk: Number
    average_delay_days: Number
    lead_time_mean: Number
    lead_time_sd: Number
    fill_rate: Number
    defect_rate: Number
    spend: Number
    spend_share: Number
    score: Number
    tier: Literal["strong", "watch", "at_risk"]
    trend: Number
    open_orders: int
    overdue_orders: int
    quarters: list[QuarterOut]
    products: list[str]


class SuppliersOut(Schema):
    on_time_rate: Number
    suppliers: list[SupplierScoreOut]


class InboundOut(Schema):
    id: str
    product_id: str
    supplier_id: str
    warehouse_id: str
    quantity: int
    ordered: date
    promised: date
    expected: date = Field(description="Promised date plus the supplier's average delay.")
    overdue: bool


class NeedOut(Schema):
    product_id: str
    quantity: int
    short: int


class PlanLineOut(Schema):
    id: str
    product_id: str
    supplier_id: str
    quantity: int
    unit_cost: int
    cost: int
    delay_risk: Number
    lead_time_days: Number
    incumbent: bool


class PlanOut(Schema):
    status: Literal["optimal", "budget_infeasible", "capacity_infeasible"]
    budget: int
    service_level: int
    priority: str
    minimum_budget: int | None
    total_cost: int
    revenue_covered: Number
    revenue_needed: Number
    lines: list[PlanLineOut]
    needs: list[NeedOut]


class ImpactOut(Schema):
    id: str
    lost_revenue: Number


class RunOut(Schema):
    service: Number
    fill: list[Number]
    added_loss_low: Number
    added_loss_median: Number
    added_loss_high: Number
    units_lost: Number
    recovery_week: int | None
    products: list[ImpactOut]
    warehouses: list[ImpactOut]


class SimulationOut(Schema):
    scenario: ScenarioOut
    weeks: int
    start_week: int
    runs: int
    baseline_service: Number
    baseline_fill: list[Number]
    exposed_products: list[str]
    without_response: RunOut
    with_response: RunOut


class EvidenceOut(Schema):
    label: str
    value: str
    section: str


class BriefOut(Schema):
    id: str
    question: str
    keywords: list[str]
    answer: str
    points: list[str]
    evidence: list[EvidenceOut]
    featured: bool


class AlertOut(Schema):
    id: str
    level: Literal["critical", "warning", "info"]
    title: str
    detail: str
    section: str


class OverviewOut(Schema):
    as_of: date
    forecast_revenue: Number
    forecast_revenue_change: Number
    stock_value: Number
    lines_at_risk: int
    lines_total: int
    on_time_rate: Number
    replenishment_cost: Number
    history_start: date
    revenue_history: list[Number]
    revenue_last_year: list[Number]
    revenue_forecast: list[Number]
    status_counts: dict[str, int]
    alerts: list[AlertOut]


class DecisionIn(BaseModel):
    status: Literal["approved", "held"]
    quantity: int = Field(gt=0, le=1_000_000)


class DecisionOut(Schema):
    id: str
    product_id: str
    supplier_id: str
    quantity: int
    cost: int
    status: Literal["approved", "held"]
    decided_at: datetime
