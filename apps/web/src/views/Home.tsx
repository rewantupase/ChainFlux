import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import { useState } from "react";

import type { Alert, Overview, StockStatus } from "../api/types";
import { useApi } from "../api/useApi";
import { LineChart } from "../components/charts";
import { Group, Loaded, Metric, Row, Tile } from "../components/ui";
import { useWorkspace } from "../context";
import { change, percent, rupees, weekLabels } from "../format";
import { stockStatus } from "./Inventory";

const alertLook = {
  critical: [CircleAlert, "red"],
  warning: [TriangleAlert, "orange"],
  info: [Info, "blue"],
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

export function Home() {
  const state = useApi<Overview>("/api/overview");
  return (
    <Loaded state={state} height={560}>
      {(data) => <HomeContent data={data} />}
    </Loaded>
  );
}

function HomeContent({ data }: { data: Overview }) {
  const { go } = useWorkspace();
  const [all, setAll] = useState(false);
  const history = data.revenue_history;
  const ahead = data.revenue_forecast;
  const gap = Array<null>(history.length).fill(null);
  const order: StockStatus[] = ["critical", "reorder", "healthy", "excess"];

  return (
    <>
      <div className="metrics">
        <Metric
          label="Sales, next 4 weeks"
          value={rupees(data.forecast_revenue)}
          note={`${change(data.forecast_revenue_change)} on last year`}
          onClick={() => go("demand-intelligence")}
        />
        <Metric
          label="Critical stock lines"
          value={String(data.lines_at_risk)}
          note={`of ${data.lines_total} lines`}
          onClick={() => go("inventory-intelligence", "critical")}
        />
        <Metric
          label="Orders on time"
          value={percent(data.on_time_rate)}
          note="last 12 months"
          onClick={() => go("supplier-intelligence")}
        />
        <Metric
          label="To replenish"
          value={rupees(data.replenishment_cost)}
          note="at current suppliers"
          onClick={() => go("procurement-studio")}
        />
      </div>

      <Group title="Weekly sales">
        <div className="card pad">
          <LineChart
            label="Weekly sales, last 52 weeks and 12-week forecast"
            labels={weekLabels(data.history_start, history.length + ahead.length)}
            series={[
              { name: "Actual", color: "var(--chart-1)", values: [...history, ...ahead.map(() => null)] },
              { name: "Forecast", color: "var(--chart-2)", values: [...gap, ...ahead] },
              {
                name: "Same weeks last year",
                color: "var(--chart-context)",
                values: [...gap, ...data.revenue_last_year],
              },
            ]}
            format={rupees}
            axis={(value) => `₹${value / 1e7} Cr`}
          />
        </div>
      </Group>

      <div className="columns">
        <Group
          title="Needs attention"
          action={
            data.alerts.length > 5 ? (
              <button type="button" className="link" onClick={() => setAll(!all)}>
                {all ? "Show fewer" : `Show all ${data.alerts.length}`}
              </button>
            ) : null
          }
        >
          <AlertRows alerts={all ? data.alerts : data.alerts.slice(0, 5)} />
        </Group>

        <Group title="Stock health">
          <div className="card list">
            <div className="pad pb-2">
              <p className="dim small mb-3">{rupees(data.stock_value)} of stock on hand</p>
              <div className="stack" aria-hidden="true">
                {order.map((key) => (
                  <i
                    key={key}
                    style={{ flex: data.status_counts[key], background: `var(--st-${key})` }}
                  />
                ))}
              </div>
            </div>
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
        </Group>
      </div>
    </>
  );
}
