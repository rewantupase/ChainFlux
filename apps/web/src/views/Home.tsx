import { ArrowUpRight, CircleAlert, Info, TriangleAlert } from "lucide-react";
import { useState } from "react";

import type { Alert, Inbound, Inventory, Overview, StockLine, StockStatus } from "../api/types";
import { useApi } from "../api/useApi";
import sculpture from "../assets/sculpture.webp";
import { Bar, LineChart } from "../components/charts";
import { NotchPanel } from "../components/NotchPanel";
import {
  Badge,
  Group,
  Loaded,
  Metric,
  ProductIcon,
  ProductTile,
  Row,
  Segmented,
  Sheet,
  Tile,
} from "../components/ui";
import { useWorkspace } from "../context";
import { change, days, localDate, percent, rupees, shortDate, units, weekLabels } from "../format";
import { stockStatus } from "./Inventory";

const alertLook = {
  critical: [CircleAlert, "critical"],
  warning: [TriangleAlert, "warning"],
  info: [Info, "info"],
} as const;

export function AlertRows({ alerts, onOpen }: { alerts: Alert[]; onOpen?: () => void }) {
  const { go } = useWorkspace();
  return (
    <div className="card list">
      {alerts.map((alert) => {
        const [icon, tint] = alertLook[alert.level];
        return (
          <Row
            key={alert.id}
            icon={<Tile icon={icon} tint={tint} />}
            title={alert.title}
            detail={alert.detail}
            onClick={() => {
              onOpen?.();
              go(alert.section, alert.id);
            }}
          />
        );
      })}
    </div>
  );
}

const order: StockStatus[] = ["critical", "reorder", "healthy", "excess"];

export function Home() {
  const overview = useApi<Overview>("/api/overview");
  const stock = useApi<Inventory>("/api/inventory?service_level=95");
  const inbound = useApi<Inbound[]>("/api/inbound");
  return (
    <>
      <Loaded state={overview} height={150}>
        {(data) => <Metrics data={data} />}
      </Loaded>
      <Loaded state={overview} height={380}>
        {(data) => <Lead data={data} />}
      </Loaded>
      <Loaded state={stock} height={400}>
        {(data) => <Attention lines={data.lines} />}
      </Loaded>
      <div className="bento tail">
        <Loaded state={inbound} height={400}>
          {(data) => <Deliveries orders={data} />}
        </Loaded>
        <Loaded state={overview} height={400}>
          {(data) => <Health data={data} />}
        </Loaded>
      </div>
    </>
  );
}

function Metrics({ data }: { data: Overview }) {
  const { go } = useWorkspace();
  const ahead = data.revenue_forecast;
  const low = Math.min(...ahead) * 0.94;
  const span = Math.max(...ahead) - low;
  const flat = order.flatMap((key) => Array<StockStatus>(data.status_counts[key]).fill(key));
  return (
    <div className="metrics">
      <Metric
        label="Sales, next 4 weeks"
        value={rupees(data.forecast_revenue)}
        note={`${change(data.forecast_revenue_change)} on last year`}
        onClick={() => go("demand-intelligence")}
        viz={
          <div className="bars">
            {ahead.map((value, index) => (
              <i
                key={index}
                className={index < 4 ? "on" : undefined}
                style={{
                  height: `${25 + ((value - low) / span) * 75}%`,
                  animationDelay: `${index * 30}ms`,
                }}
              />
            ))}
          </div>
        }
      />
      <Metric
        label="Critical stock lines"
        value={String(data.lines_at_risk)}
        note={`of ${data.lines_total} lines`}
        onClick={() => go("inventory-intelligence", "critical")}
        viz={
          <div className="dots">
            {flat.map((status, index) => (
              <i
                key={index}
                style={
                  status === "critical" || status === "reorder"
                    ? { background: `var(--st-${status})` }
                    : undefined
                }
              />
            ))}
          </div>
        }
      />
      <Metric
        label="Orders on time"
        value={percent(data.on_time_rate)}
        note="last 12 months"
        onClick={() => go("supplier-intelligence")}
        viz={<Gauge share={data.on_time_rate} />}
      />
      <Metric
        label="To replenish"
        value={rupees(data.replenishment_cost)}
        note={`${percent(data.replenishment_cost / data.stock_value)} of stock value`}
        onClick={() => go("procurement-studio")}
        viz={
          <div className="grid w-full gap-1.5">
            <Bar share={data.replenishment_cost / data.stock_value} />
            <Bar share={1} color="var(--chart-1)" />
          </div>
        }
      />
    </div>
  );
}

/** Ticks around an arc, filled up to the share. */
function Gauge({ share }: { share: number }) {
  const ticks = 31;
  return (
    <svg viewBox="0 0 108 56" height="52" aria-hidden="true">
      {Array.from({ length: ticks }, (_, index) => {
        const angle = Math.PI * (1 - index / (ticks - 1));
        const on = index / (ticks - 1) <= share;
        return (
          <line
            key={index}
            x1={54 + 36 * Math.cos(angle)}
            y1={54 - 36 * Math.sin(angle)}
            x2={54 + 51 * Math.cos(angle)}
            y2={54 - 51 * Math.sin(angle)}
            stroke={on ? "var(--chart-2)" : "var(--fill-strong)"}
            strokeWidth={2.6}
            strokeLinecap="round"
          />
        );
      })}
    </svg>
  );
}

function Lead({ data }: { data: Overview }) {
  const { go } = useWorkspace();
  const history = data.revenue_history;
  const ahead = data.revenue_forecast;
  const gap = Array<null>(history.length).fill(null);
  return (
    <div className="bento lead">
      <section className="card pad">
        <h2 className="mb-4">Weekly sales</h2>
        <LineChart
          label="Weekly sales, last 52 weeks and 12-week forecast"
          labels={weekLabels(data.history_start, history.length + ahead.length)}
          series={[
            {
              name: "Actual",
              color: "var(--chart-1)",
              values: [...history, ...ahead.map(() => null)],
              area: true,
            },
            { name: "Forecast", color: "var(--chart-2)", values: [...gap, ...ahead], area: true },
            {
              name: "Same weeks last year",
              color: "var(--chart-context)",
              values: [...gap, ...data.revenue_last_year],
            },
          ]}
          format={rupees}
          axis={(value) => `₹${value / 1e7} Cr`}
        />
      </section>
      <section className="card black feature">
        <img src={sculpture} alt="" width={250} height={250} />
        <div className="words">
          <h2>
            {data.lines_at_risk} shelves will probably run out before new stock arrives
          </h2>
          <button
            type="button"
            className="button small mt-5 w-full max-w-80"
            onClick={() => go("ai-decision-workspace", "today")}
          >
            See what to order
            <ArrowUpRight size={18} aria-hidden="true" />
          </button>
        </div>
      </section>
    </div>
  );
}

function Attention({ lines }: { lines: StockLine[] }) {
  const { product, warehouse, supplier, go } = useWorkspace();
  const [status, setStatus] = useState<StockStatus>("critical");
  const [picked, setPicked] = useState<StockLine | null>(null);
  const shown = lines
    .filter((line) => line.status === status)
    .sort(
      (a, b) =>
        b.weekly_demand * product(b.product_id).price -
        a.weekly_demand * product(a.product_id).price,
    );
  const line = picked?.status === status ? picked : shown[0];
  const count = (key: StockStatus) => lines.filter((item) => item.status === key).length;

  return (
    <NotchPanel
      tabs={
        <Segmented
          label="Stock that needs attention"
          hideLabel
          options={(["critical", "reorder", "excess"] as const).map((value) => ({
            value,
            label: `${stockStatus[value].label} ${count(value)}`,
          }))}
          value={status}
          onChange={setStatus}
        />
      }
    >
      <h2 className="sr-only">Stock that needs attention</h2>
      {line ? (
        <div className="split">
          <div className="picks">
            {shown.map((item) => (
              <button
                key={`${item.product_id}.${item.warehouse_id}`}
                type="button"
                className="pick"
                aria-pressed={item === line}
                onClick={() => setPicked(item)}
              >
                <ProductTile category={product(item.product_id).category} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium leading-tight">{product(item.product_id).name}</span>
                  <small>{warehouse(item.warehouse_id).name}</small>
                </span>
                <span className="num text-right">{days(item.days_of_cover)}</span>
              </button>
            ))}
          </div>
          <div className="focus" aria-live="polite">
            <div key={`${line.product_id}.${line.warehouse_id}`} className="swap grid gap-4">
              <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
                <div>
                  <h3 className="text-[25px] font-medium leading-tight tracking-[-0.04em]">
                    {product(line.product_id).name}
                  </h3>
                  <p className="soft">
                    {warehouse(line.warehouse_id).name}, supplied by {supplier(line.supplier_id).name}
                  </p>
                </div>
              </div>
              <div className="tiles num">
                <div>
                  <strong>{units(line.on_hand)}</strong>
                  <small>On hand</small>
                </div>
                <div>
                  <strong>{units(line.on_order)}</strong>
                  <small>On order</small>
                </div>
                <div>
                  <strong>{units(line.suggested_quantity)}</strong>
                  <small>To order</small>
                </div>
              </div>
              <p>
                {line.status === "excess"
                  ? `${days(line.days_of_cover)} of stock, worth ${rupees(line.value)}. Pause orders until it sells down.`
                  : `${days(line.days_of_cover)} of stock on hand and ${days(line.restock_days)} to restock. The order costs ${rupees(line.suggested_quantity * product(line.product_id).unit_cost)}.`}
              </p>
            </div>
            <div className="mt-auto grid grid-cols-2 gap-2">
              <button
                type="button"
                className="button small"
                onClick={() => go("demand-intelligence", line.product_id)}
              >
                See forecast
              </button>
              <button
                type="button"
                className="button small white"
                onClick={() =>
                  line.status === "excess"
                    ? go("inventory-intelligence", `stock.${line.product_id}.${line.warehouse_id}`)
                    : go("procurement-studio")
                }
              >
                {line.status === "excess" ? "See details" : "Plan purchase"}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <p className="relative p-8 text-center">Nothing here needs attention.</p>
      )}
    </NotchPanel>
  );
}

const WEEKS = 8;

function Deliveries({ orders }: { orders: Inbound[] }) {
  const { catalog, supplier, product, warehouse } = useWorkspace();
  const [open, setOpen] = useState<string | null>(null);
  const start = localDate(catalog.as_of).getTime();
  const span = WEEKS * 7 * 864e5;
  const at = (date: string) => Math.min(1, (localDate(date).getTime() - start) / span);
  const lanes = [...new Set(orders.map((item) => item.supplier_id))].map((id) => {
    const rows = orders.filter((item) => item.supplier_id === id);
    return {
      id,
      rows,
      from: at(rows[0]?.expected ?? catalog.as_of),
      to: at(rows.at(-1)?.expected ?? catalog.as_of),
      late: rows.filter((item) => item.overdue).length,
      categories: [...new Set(rows.map((item) => product(item.product_id).category))],
    };
  });
  const labels = weekLabels(catalog.as_of, WEEKS).filter((_, index) => index % 2 === 0);
  const lane = lanes.find((item) => item.id === open);

  return (
    <section className="card pad h-full">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2>Deliveries on the way</h2>
        <span className="dim small num">{orders.length} orders</span>
      </div>
      <div className="timeline pb-6">
        <div className="weeks" aria-hidden="true">
          {labels.map((label) => (
            <span key={label}>{label.replace(/ \d{4}$/, "")}</span>
          ))}
        </div>
        {lanes.map((item, index) => {
          const width = Math.max(item.to - item.from, 0.02);
          return (
            <div key={item.id} className="lane">
              <span>{supplier(item.id).name}</span>
              <div className="track">
                <button
                  type="button"
                  className={item.late ? "late" : undefined}
                  style={{
                    left: `min(${item.from * 100}%, 100% - 78px)`,
                    width: `${width * 100}%`,
                    animationDelay: `${150 + index * 60}ms`,
                  }}
                  aria-label={`${supplier(item.id).name}: ${item.rows.length} orders${item.late ? `, ${item.late} overdue` : ""}`}
                  onClick={() => setOpen(item.id)}
                >
                  <span className="num">{item.rows.length}</span>
                  <span className="faces">
                    {item.categories.slice(0, width > 0.3 ? 4 : 1).map((category) => (
                      <i key={category}>
                        <ProductIcon category={category} size={15} />
                      </i>
                    ))}
                  </span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <p className="dim mt-3 text-[13px]">
        Each pill runs from the first expected arrival to the last. Violet means an order is overdue.
      </p>
      {lane ? (
        <Sheet title={supplier(lane.id).name} onClose={() => setOpen(null)}>
          <Group footer="Expected dates add the supplier's average delay to the promised date.">
            <div className="card list">
              {lane.rows.map((item) => (
                <Row
                  key={item.id}
                  icon={<ProductTile category={product(item.product_id).category} />}
                  title={product(item.product_id).name}
                  detail={`${units(item.quantity)} units to ${warehouse(item.warehouse_id).name}`}
                  end={
                    <span className="grid justify-items-end gap-1">
                      {shortDate(item.expected)}
                      {item.overdue ? <Badge tone="red">Overdue</Badge> : null}
                    </span>
                  }
                />
              ))}
            </div>
          </Group>
        </Sheet>
      ) : null}
    </section>
  );
}

/** One tick per stock line, coloured by status. */
function LineArc({ counts }: { counts: Record<StockStatus, number> }) {
  const ticks = order.flatMap((key) => Array<StockStatus>(counts[key]).fill(key));
  return (
    <svg viewBox="0 0 240 126" className="block w-full" aria-hidden="true">
      {ticks.map((status, index) => {
        const angle = Math.PI * (1 - index / (ticks.length - 1));
        const [x, y] = [Math.cos(angle), -Math.sin(angle)];
        return (
          <line
            key={index}
            x1={120 + 88 * x}
            y1={122 + 88 * y}
            x2={120 + 116 * x}
            y2={122 + 116 * y}
            stroke={`var(--st-${status})`}
            strokeWidth={3}
            strokeLinecap="round"
          />
        );
      })}
    </svg>
  );
}

function Health({ data }: { data: Overview }) {
  const { go } = useWorkspace();
  return (
    <section className="card list flex h-full flex-col">
      <div className="pad">
        <h2>Stock health</h2>
        <div className="relative mx-auto mt-5 max-w-[270px]">
          <LineArc counts={data.status_counts} />
          <div className="absolute inset-x-0 bottom-0 text-center">
            <p className="num text-[42px] font-medium leading-none tracking-[-0.055em]">
              {percent(data.status_counts.healthy / data.lines_total)}
            </p>
            <p className="dim small mt-1">healthy</p>
          </div>
        </div>
        <p className="dim small mt-4 text-center">{rupees(data.stock_value)} of stock on hand</p>
      </div>
      <div className="mt-auto pb-1">
        {order.map((key) => (
          <Row
            key={key}
            title={
              <span className="flex items-center gap-2.5">
                <i className="dot" style={{ background: `var(--st-${key})` }} />
                {stockStatus[key].label}
              </span>
            }
            end={data.status_counts[key]}
            onClick={() => go("inventory-intelligence", key)}
          />
        ))}
      </div>
    </section>
  );
}
