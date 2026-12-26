import { Anchor, ChevronDown, Factory, TrendingUp, Warehouse } from "lucide-react";
import { useState } from "react";

import type { Run, Scenario, Simulation } from "../api/types";
import { useApi } from "../api/useApi";
import { Bar, LineChart } from "../components/charts";
import { Group, Loaded, Metric, Row, Segmented, Sheet, Tile } from "../components/ui";
import { useWorkspace } from "../context";
import { percent, rupees, units, weekLabels } from "../format";

const kinds = {
  supplier: { icon: Factory, tint: "indigo", title: "Supplier outages" },
  warehouse: { icon: Warehouse, tint: "orange", title: "Warehouse closures" },
  port: { icon: Anchor, tint: "teal", title: "Network events" },
  surge: { icon: TrendingUp, tint: "green", title: "Network events" },
} as const;

/** One sentence comparing the two runs, including when the response backfires. */
export function verdict(without: Run, response: Run): string {
  const saved = without.added_loss_median - response.added_loss_median;
  if (without.added_loss_median < 50_000 && Math.abs(saved) < 50_000) {
    return "Stock on hand absorbs this. No response is needed.";
  }
  if (saved < -50_000) {
    return `Do not respond this way. It would lose ${rupees(-saved)} more than waiting, because the response is slower than the disruption.`;
  }
  if (saved < without.added_loss_median * 0.1) {
    return "The response barely helps. The loss comes from stock that is already short.";
  }
  return `Responding protects ${rupees(saved)} of sales in the median run.`;
}

export function Risk({ focus }: { focus?: string }) {
  const { catalog } = useWorkspace();
  const [id, setId] = useState(
    catalog.scenarios.some((item) => item.id === focus) ? (focus as string) : "port",
  );
  const [weeks, setWeeks] = useState(4);
  const [picking, setPicking] = useState(false);
  const scenario = catalog.scenarios.find((item) => item.id === id) as Scenario;
  const state = useApi<Simulation>(`/api/simulation?scenario=${id}&weeks=${weeks}`);

  return (
    <>
      <button type="button" className="card row mb-4" onClick={() => setPicking(true)}>
        <Tile icon={kinds[scenario.kind].icon} tint={kinds[scenario.kind].tint} />
        <span className="main">
          <span className="title">{scenario.name}</span>
          <span className="detail">{scenario.description}</span>
        </span>
        <ChevronDown className="chevron" size={20} aria-hidden="true" />
        <span className="sr-only">Change scenario</span>
      </button>
      <div className="mb-5">
        <Segmented
          label="How long it lasts"
          options={catalog.durations.map((value) => ({ value, label: `${value} weeks` }))}
          value={weeks}
          onChange={setWeeks}
        />
      </div>
      <Loaded state={state} height={640}>
        {(data) => <Result data={data} />}
      </Loaded>
      {picking ? (
        <Sheet title="Choose a scenario" onClose={() => setPicking(false)}>
          <ScenarioList
            onPick={(picked) => {
              setId(picked);
              setPicking(false);
            }}
          />
        </Sheet>
      ) : null}
    </>
  );
}

function ScenarioList({ onPick }: { onPick: (id: string) => void }) {
  const { catalog } = useWorkspace();
  return ["Network events", "Warehouse closures", "Supplier outages"].map((title) => (
    <Group key={title} title={title}>
      <div className="card list">
        {catalog.scenarios
          .filter((item) => kinds[item.kind].title === title)
          .map((item) => (
            <Row
              key={item.id}
              icon={<Tile icon={kinds[item.kind].icon} tint={kinds[item.kind].tint} />}
              title={item.name}
              onClick={() => onPick(item.id)}
            />
          ))}
      </div>
    </Group>
  ));
}

function loss(value: number): string {
  return value <= 0 ? "None" : rupees(value);
}

function recovery(run: Run): string {
  return run.recovery_week === null ? "after week 12" : `by week ${run.recovery_week + 1}`;
}

function Result({ data }: { data: Simulation }) {
  const { product, warehouse, catalog, go } = useWorkspace();
  const { without_response: without, with_response: response } = data;
  const floor = Math.min(...without.fill, ...response.fill, ...data.baseline_fill);
  const products = without.products.filter((item) => item.lost_revenue > 1000);
  const most = Math.max(...products.map((item) => item.lost_revenue), 1);
  const sites = without.warehouses.filter((item) => item.lost_revenue > 1000);
  const mostSite = Math.max(...sites.map((item) => item.lost_revenue), 1);

  return (
    <>
      <div className="card pad mb-4">
        <p className="text-xl font-bold">{verdict(without, response)}</p>
        <p className="dim mt-1">Response: {data.scenario.response}</p>
      </div>
      <div className="metrics">
        <Metric
          label="Added loss, no response"
          value={loss(without.added_loss_median)}
          note={`${loss(without.added_loss_low)} to ${loss(without.added_loss_high)}`}
        />
        <Metric
          label="Added loss, with response"
          value={loss(response.added_loss_median)}
          note={`${loss(response.added_loss_low)} to ${loss(response.added_loss_high)}`}
        />
        <Metric
          label="Demand served, no response"
          value={percent(without.service, 1)}
          note={`normally ${percent(data.baseline_service, 1)}`}
        />
        <Metric
          label="Units not sold"
          value={units(Math.max(0, without.units_lost))}
          note={`recovers ${recovery(without)}`}
        />
      </div>
      <Group
        title="Demand served each week"
        footer={`Average of ${data.runs} simulated runs. Each run uses the same random demand and lead times with and without the disruption. Loss ranges cover 80% of runs.`}
      >
        <div className="card pad">
          <LineChart
            label="Share of demand served each week"
            labels={weekLabels(catalog.as_of, data.baseline_fill.length)}
            series={[
              { name: "No disruption", color: "var(--chart-context)", values: data.baseline_fill },
              { name: "No response", color: "var(--chart-2)", values: without.fill },
              { name: "With response", color: "var(--chart-1)", values: response.fill },
            ]}
            shade={{
              from: data.start_week,
              to: data.start_week + data.weeks,
              name: "Disruption",
            }}
            format={(value) => percent(value, 1)}
            axis={(value) => percent(value)}
            min={Math.min(0.8, Math.floor(floor * 5) / 5)}
            max={1}
          />
        </div>
      </Group>
      <div className="columns">
        <Group title="Products hit hardest">
          <div className="card list">
            {products.length ? (
              products.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="row"
                  onClick={() => go("inventory-intelligence", item.id)}
                >
                  <span className="main grid gap-2">
                    <span className="flex justify-between gap-3">
                      <span className="font-medium">{product(item.id).name}</span>
                      <span className="num">{rupees(item.lost_revenue)}</span>
                    </span>
                    <Bar share={item.lost_revenue / most} color="var(--chart-2)" />
                  </span>
                </button>
              ))
            ) : (
              <p className="pad dim">No product loses meaningful sales.</p>
            )}
          </div>
        </Group>
        <Group title="Where sales are lost">
          <div className="card list">
            {sites.length ? (
              sites.map((item) => (
                <div key={item.id} className="row">
                  <div className="main grid gap-2">
                    <span className="flex justify-between gap-3">
                      <span className="font-medium">{warehouse(item.id).name}</span>
                      <span className="num">{rupees(item.lost_revenue)}</span>
                    </span>
                    <Bar share={item.lost_revenue / mostSite} color="var(--chart-2)" />
                  </div>
                </div>
              ))
            ) : (
              <p className="pad dim">No warehouse loses meaningful sales.</p>
            )}
          </div>
        </Group>
      </div>
      <p className="dim small px-1">Losses by product and warehouse are averages with no response.</p>
    </>
  );
}
