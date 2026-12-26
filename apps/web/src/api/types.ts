import type { SectionId } from "../sections";

export interface Product {
  id: string;
  name: string;
  category: string;
  unit_cost: number;
  price: number;
  pack_size: number;
}
export interface Warehouse {
  id: string;
  name: string;
}
export interface Supplier {
  id: string;
  name: string;
  city: string;
  imported: boolean;
  contract_days: number;
}
export interface Scenario {
  id: string;
  kind: "supplier" | "port" | "warehouse" | "surge";
  target: string | null;
  name: string;
  description: string;
  response: string;
}
export type Priority = "cost" | "balanced" | "reliability";
export interface Catalog {
  as_of: string;
  workspace: { id: string; name: string; description: string };
  products: Product[];
  warehouses: Warehouse[];
  suppliers: Supplier[];
  scenarios: Scenario[];
  service_levels: number[];
  budgets: number[];
  priorities: Priority[];
  durations: number[];
}

export interface DemandSummary {
  product_id: string;
  model_name: string;
  wape: number;
  next_four_weeks: number;
  change_on_last_year: number;
  recent: number[];
}
export interface Forecast {
  product_id: string;
  warehouse_id: string;
  model_id: string;
  model_name: string;
  test_wape: number;
  test_bias: number;
  history_start: string;
  history: number[];
  last_year: number[];
  mean: number[];
  low: number[];
  high: number[];
  scores: { id: string; name: string; validation_wape: number; test_wape: number }[];
}

export type StockStatus = "critical" | "reorder" | "healthy" | "excess";
export interface StockLine {
  product_id: string;
  warehouse_id: string;
  supplier_id: string;
  on_hand: number;
  on_order: number;
  weekly_demand: number;
  lead_time_days: number;
  restock_days: number;
  safety_stock: number;
  reorder_point: number;
  order_up_to: number;
  days_of_cover: number;
  stockout_risk: number;
  suggested_quantity: number;
  status: StockStatus;
  value: number;
  abc: "A" | "B" | "C";
}
export interface Inventory {
  service_level: number;
  total_value: number;
  replenishment_cost: number;
  lines: StockLine[];
}

export type Tier = "strong" | "watch" | "at_risk";
export interface SupplierScore {
  supplier_id: string;
  orders: number;
  on_time_rate: number;
  delay_risk: number;
  average_delay_days: number;
  lead_time_mean: number;
  lead_time_sd: number;
  fill_rate: number;
  defect_rate: number;
  spend: number;
  spend_share: number;
  score: number;
  tier: Tier;
  trend: number;
  open_orders: number;
  overdue_orders: number;
  quarters: { label: string; on_time_rate: number }[];
  products: string[];
}
export interface Suppliers {
  on_time_rate: number;
  suppliers: SupplierScore[];
}

export interface PlanLine {
  id: string;
  product_id: string;
  supplier_id: string;
  quantity: number;
  unit_cost: number;
  cost: number;
  delay_risk: number;
  lead_time_days: number;
  incumbent: boolean;
}
export interface Plan {
  status: "optimal" | "budget_infeasible" | "capacity_infeasible";
  budget: number;
  minimum_budget: number | null;
  total_cost: number;
  revenue_covered: number;
  revenue_needed: number;
  lines: PlanLine[];
  needs: { product_id: string; quantity: number; short: number }[];
}
export interface Decision {
  id: string;
  product_id: string;
  supplier_id: string;
  quantity: number;
  cost: number;
  status: "approved" | "held";
  decided_at: string;
}

export interface Inbound {
  id: string;
  product_id: string;
  supplier_id: string;
  warehouse_id: string;
  quantity: number;
  ordered: string;
  promised: string;
  expected: string;
  overdue: boolean;
}

export interface Impact {
  id: string;
  lost_revenue: number;
}
export interface Run {
  service: number;
  fill: number[];
  added_loss_low: number;
  added_loss_median: number;
  added_loss_high: number;
  units_lost: number;
  recovery_week: number | null;
  products: Impact[];
  warehouses: Impact[];
}
export interface Simulation {
  scenario: Scenario;
  weeks: number;
  start_week: number;
  runs: number;
  baseline_service: number;
  baseline_fill: number[];
  exposed_products: string[];
  without_response: Run;
  with_response: Run;
}

export interface Brief {
  id: string;
  question: string;
  keywords: string[];
  answer: string;
  points: string[];
  evidence: { label: string; value: string; section: SectionId }[];
  featured: boolean;
}
export interface Alert {
  id: string;
  level: "critical" | "warning" | "info";
  title: string;
  detail: string;
  section: SectionId;
}
export interface Overview {
  as_of: string;
  forecast_revenue: number;
  forecast_revenue_change: number;
  stock_value: number;
  lines_at_risk: number;
  lines_total: number;
  on_time_rate: number;
  replenishment_cost: number;
  history_start: string;
  revenue_history: number[];
  revenue_last_year: number[];
  revenue_forecast: number[];
  status_counts: Record<StockStatus, number>;
  alerts: Alert[];
}
export interface Health {
  status: "ok" | "degraded";
  service: string;
  version: string;
  environment: string;
  dependencies: { database: string; redis: string };
}
