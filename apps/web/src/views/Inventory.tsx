import { CircleAlert, CircleCheck, Layers, Search, TriangleAlert } from "lucide-react";
import { useState } from "react";

import type { Inventory as InventoryData, StockLine, StockStatus } from "../api/types";
import { useApi } from "../api/useApi";
import { Badge, Group, Loaded, Metric, ProductTile, Row, Segmented, Sheet } from "../components/ui";
import { useWorkspace } from "../context";
import { days, percent, rupees, units } from "../format";

export const stockStatus = {
  critical: { label: "Critical", tone: "red", icon: CircleAlert },
  reorder: { label: "Reorder", tone: "orange", icon: TriangleAlert },
  healthy: { label: "Healthy", tone: "green", icon: CircleCheck },
  excess: { label: "Excess", tone: undefined, icon: Layers },
} as const;

const order: StockStatus[] = ["critical", "reorder", "healthy", "excess"];

function StatusBadge({ status }: { status: StockStatus }) {
  const { label, tone, icon: Icon } = stockStatus[status];
  return (
    <Badge tone={tone}>
      <Icon size={13} strokeWidth={2.6} aria-hidden="true" />
      {label}
    </Badge>
  );
}

const lineKey = (line: StockLine) => `${line.product_id}.${line.warehouse_id}`;

export function Inventory({ focus }: { focus?: string }) {
  const { catalog, product, warehouse } = useWorkspace();
  const [level, setLevel] = useState(95);
  const [place, setPlace] = useState("all");
  const [status, setStatus] = useState<StockStatus | "all">(() => {
    if (focus?.startsWith("stock.")) return "critical";
    return order.find((item) => item === focus) ?? "all";
  });
  const [query, setQuery] = useState(() =>
    focus?.startsWith("p-") ? product(focus).name : "",
  );
  const [open, setOpen] = useState<string | null>(
    focus?.startsWith("stock.") ? focus.slice("stock.".length) : null,
  );
  const state = useApi<InventoryData>(`/api/inventory?service_level=${level}`);
  const line = state.data?.lines.find((item) => lineKey(item) === open);

  return (
    <>
      <div className="grid gap-4 mb-5 md:grid-cols-2">
        <Segmented
          label="Service level target"
          options={catalog.service_levels.map((value) => ({ value, label: `${value}%` }))}
          value={level}
          onChange={setLevel}
        />
        <Segmented
          label="Warehouse"
          options={[
            { value: "all", label: "All" },
            ...catalog.warehouses.map((item) => ({
              value: item.id,
              label: item.name.replace(" NCR", ""),
            })),
          ]}
          value={place}
          onChange={setPlace}
        />
      </div>
      <Loaded state={state} height={640}>
        {(data) => {
          const here = data.lines.filter((item) => place === "all" || item.warehouse_id === place);
          const shown = here
            .filter((item) => status === "all" || item.status === status)
            .filter((item) =>
              product(item.product_id).name.toLowerCase().includes(query.trim().toLowerCase()),
            )
            .sort(
              (a, b) =>
                order.indexOf(a.status) - order.indexOf(b.status) ||
                b.stockout_risk - a.stockout_risk,
            );
          const cost = here.reduce(
            (sum, item) => sum + item.suggested_quantity * product(item.product_id).unit_cost,
            0,
          );
          return (
            <>
              <div className="metrics" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <Metric
                  label="Stock on hand"
                  value={rupees(here.reduce((sum, item) => sum + item.value, 0))}
                  note={`${here.length} stock lines`}
                />
                <Metric
                  label="To replenish"
                  value={rupees(cost)}
                  note={`${here.filter((item) => item.suggested_quantity > 0).length} lines to order`}
                />
              </div>
              <label className="field mb-3">
                <Search size={18} aria-hidden="true" />
                <span className="sr-only">Search products</span>
                <input
                  id="stock-search"
                  type="search"
                  placeholder="Search products"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <div className="chips mb-4" role="group" aria-label="Status">
                {(["all", ...order] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="chip"
                    aria-pressed={status === item}
                    onClick={() => setStatus(item)}
                  >
                    {item === "all" ? (
                      "All"
                    ) : (
                      <>
                        <i className="dot" style={{ background: `var(--st-${item})` }} />
                        {stockStatus[item].label}
                      </>
                    )}
                    <span className="num opacity-60">
                      {item === "all" ? here.length : here.filter((x) => x.status === item).length}
                    </span>
                  </button>
                ))}
              </div>
              <Group>
                {shown.length ? (
                  <div className="card list">
                    {shown.map((item) => (
                      <Row
                        key={lineKey(item)}
                        icon={<ProductTile category={product(item.product_id).category} />}
                        title={product(item.product_id).name}
                        detail={`${warehouse(item.warehouse_id).name} · ${days(item.days_of_cover)}`}
                        end={
                          <span className="grid justify-items-end gap-1">
                            <StatusBadge status={item.status} />
                            {item.suggested_quantity ? (
                              <span className="dim small">Order {units(item.suggested_quantity)}</span>
                            ) : null}
                          </span>
                        }
                        onClick={() => setOpen(lineKey(item))}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="card pad">
                    <p className="font-semibold">No stock lines match</p>
                    <button
                      type="button"
                      className="link mt-1"
                      onClick={() => {
                        setStatus("all");
                        setQuery("");
                      }}
                    >
                      Clear filters
                    </button>
                  </div>
                )}
              </Group>
            </>
          );
        }}
      </Loaded>
      {line ? (
        <Sheet title={product(line.product_id).name} onClose={() => setOpen(null)}>
          <LineDetail line={line} level={level} />
        </Sheet>
      ) : null}
    </>
  );
}

function LineDetail({ line, level }: { line: StockLine; level: number }) {
  const { warehouse, supplier, product, go } = useWorkspace();
  const position = line.on_hand + line.on_order;
  const top = Math.max(position, line.order_up_to) * 1.04;
  const mark = (value: number) => `${(value / top) * 100}%`;
  return (
    <>
      <div className="flex items-center justify-between px-1 pb-3">
        <span className="dim">{warehouse(line.warehouse_id).name}</span>
        <StatusBadge status={line.status} />
      </div>
      <div className="card pad mb-4">
        <div className="relative pt-7 pb-7">
          <div className="stack" aria-hidden="true" style={{ background: "var(--fill)" }}>
            <i style={{ width: mark(line.on_hand), background: "var(--chart-1)" }} />
            <i style={{ width: mark(line.on_order), background: "var(--chart-1)", opacity: 0.45 }} />
          </div>
          <span
            className="absolute top-5 h-7 w-0.5"
            style={{ left: mark(line.reorder_point), background: "var(--ink)" }}
          />
          <span
            className="absolute top-0 small whitespace-nowrap"
            style={
              line.reorder_point / top > 0.5
                ? { right: `calc(100% - ${mark(line.reorder_point)})` }
                : { left: mark(line.reorder_point) }
            }
          >
            Reorder point {units(line.reorder_point)}
          </span>
          <span className="absolute bottom-0 left-0 small dim">
            {units(line.on_hand)} on hand, {units(line.on_order)} on order
          </span>
        </div>
        <p className="mt-3">
          {line.suggested_quantity
            ? `Order ${units(line.suggested_quantity)} units (${rupees(line.suggested_quantity * product(line.product_id).unit_cost)}) to get back to the target of ${units(line.order_up_to)}.`
            : line.status === "excess"
              ? "No order needed. Stock on hand covers more than 90 days of demand."
              : "No order needed. Stock on hand and on order is above the reorder point."}
        </p>
      </div>
      <div className="card list mb-4">
        <Row title="Chance of running short" detail="Before new stock could arrive" end={line.stockout_risk > 0.99 ? "Over 99%" : percent(line.stockout_risk)} />
        <Row title="Days of cover" end={days(line.days_of_cover)} />
        <Row title="Time to restock" detail="Lead time plus weekly review" end={days(line.restock_days)} />
        <Row title="Weekly demand" detail="Forecast average" end={units(line.weekly_demand)} />
        <Row title="Safety stock" detail={`For a ${level}% service level`} end={units(line.safety_stock)} />
        <Row title="Value class" detail="A lines bring in most of the revenue" end={line.abc} />
        <Row title="Supplier" end={supplier(line.supplier_id).name} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          className="button gray"
          onClick={() => go("demand-intelligence", line.product_id)}
        >
          See forecast
        </button>
        <button type="button" className="button" onClick={() => go("procurement-studio")}>
          Plan purchase
        </button>
      </div>
    </>
  );
}
