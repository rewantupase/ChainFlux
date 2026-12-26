import { useState } from "react";

import type { DemandSummary, Forecast } from "../api/types";
import { useApi } from "../api/useApi";
import { Bar, LineChart, Spark } from "../components/charts";
import { Group, Loaded, Metric, ProductTile, Row, Segmented, Sheet } from "../components/ui";
import { useWorkspace } from "../context";
import { change, percent, units, weekLabels } from "../format";

type Sort = "volume" | "growth" | "error";

export function Demand({ focus }: { focus?: string }) {
  const { product } = useWorkspace();
  const state = useApi<DemandSummary[]>("/api/demand");
  const [sort, setSort] = useState<Sort>("volume");
  const [open, setOpen] = useState<string | null>(focus?.startsWith("p-") ? focus : null);

  return (
    <>
      <div className="mb-5">
        <Segmented
          label="Sort by"
          hideLabel
          options={[
            { value: "volume", label: "Volume" },
            { value: "growth", label: "Growth" },
            { value: "error", label: "Forecast error" },
          ]}
          value={sort}
          onChange={setSort}
        />
      </div>
      <Loaded state={state} height={720}>
        {(rows) => {
          const key = {
            volume: (row: DemandSummary) => row.next_four_weeks,
            growth: (row: DemandSummary) => row.change_on_last_year,
            error: (row: DemandSummary) => row.wape,
          }[sort];
          return (
            <Group
              title="Next 4 weeks"
              footer="Forecast error is measured on the last 8 weeks, which were held back when the model was chosen."
            >
              <div className="card list">
                {[...rows]
                  .sort((a, b) => key(b) - key(a))
                  .map((row) => (
                    <Row
                      key={row.product_id}
                      icon={<ProductTile category={product(row.product_id).category} />}
                      title={product(row.product_id).name}
                      detail={
                        sort === "error"
                          ? `${percent(row.wape, 1)} error`
                          : `${change(row.change_on_last_year)} in a year`
                      }
                      end={
                        <span className="flex items-center gap-3">
                          <Spark values={row.recent} />
                          <span className="min-w-11">{units(row.next_four_weeks)}</span>
                        </span>
                      }
                      onClick={() => setOpen(row.product_id)}
                    />
                  ))}
              </div>
            </Group>
          );
        }}
      </Loaded>
      {open ? (
        <Sheet title={product(open).name} onClose={() => setOpen(null)}>
          <ForecastDetail productId={open} />
        </Sheet>
      ) : null}
    </>
  );
}

function ForecastDetail({ productId }: { productId: string }) {
  const { catalog } = useWorkspace();
  const [place, setPlace] = useState("all");
  const state = useApi<Forecast>(`/api/demand/${productId}?warehouse=${place}`);
  return (
    <>
      <div className="chips mb-4" role="group" aria-label="Warehouse">
        {[{ id: "all", name: "All" }, ...catalog.warehouses].map((item) => (
          <button
            key={item.id}
            type="button"
            className="chip"
            aria-pressed={place === item.id}
            onClick={() => setPlace(item.id)}
          >
            {item.name}
          </button>
        ))}
      </div>
      <Loaded state={state} height={480}>
        {(data) => {
          const gap = Array<null>(data.history.length).fill(null);
          const none = data.mean.map(() => null);
          const largest = Math.max(...data.scores.map((s) => s.test_wape));
          return (
            <>
              <div className="card pad mb-4">
                <LineChart
                  label="Weekly units, last 52 weeks and 12-week forecast"
                  labels={weekLabels(data.history_start, data.history.length + data.mean.length)}
                  series={[
                    { name: "Actual", color: "var(--chart-1)", values: [...data.history, ...none] },
                    { name: "Forecast", color: "var(--chart-2)", values: [...gap, ...data.mean] },
                    {
                      name: "Last year",
                      color: "var(--chart-context)",
                      values: [...gap, ...data.last_year],
                    },
                  ]}
                  band={{
                    name: "80% range",
                    low: [...gap, ...data.low],
                    high: [...gap, ...data.high],
                  }}
                  format={units}
                />
              </div>
              <div className="metrics" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <Metric
                  label="Next 4 weeks"
                  value={units(data.mean.slice(0, 4).reduce((a, b) => a + b, 0))}
                  note="units"
                />
                <Metric
                  label="Forecast error"
                  value={percent(data.test_wape, 1)}
                  note={
                    Math.abs(data.test_bias) < 0.01
                      ? "no lean either way"
                      : `leans ${percent(Math.abs(data.test_bias), 1)} ${data.test_bias > 0 ? "high" : "low"}`
                  }
                />
              </div>
              <Group
                title="Models compared"
                footer="The model with the lowest error on an earlier 16-week window is used. The bars show each model's error on the 8 weeks after it."
              >
                <div className="card list">
                  {data.scores.map((score) => (
                    <div className="row" key={score.id}>
                      <div className="main">
                        <div className="flex justify-between gap-3 mb-2">
                          <span className="font-medium">
                            {score.name}
                            {score.id === data.model_id ? <span className="dim"> · in use</span> : null}
                          </span>
                          <span className="num">{percent(score.test_wape, 1)}</span>
                        </div>
                        <Bar
                          share={score.test_wape / largest}
                          color={score.id === data.model_id ? "var(--chart-2)" : "var(--chart-context)"}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </Group>
            </>
          );
        }}
      </Loaded>
    </>
  );
}
