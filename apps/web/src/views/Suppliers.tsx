import { CircleAlert, CircleCheck, Eye } from "lucide-react";
import { useState } from "react";

import type { SupplierScore, Suppliers as SuppliersData, Tier } from "../api/types";
import { useApi } from "../api/useApi";
import { Bar } from "../components/charts";
import { Badge, Group, Loaded, Metric, Row, Sheet } from "../components/ui";
import { useWorkspace } from "../context";
import { days, percent, rupees } from "../format";

const tiers = {
  strong: { label: "Strong", tone: "green", icon: CircleCheck },
  watch: { label: "Watch", tone: "orange", icon: Eye },
  at_risk: { label: "At risk", tone: "red", icon: CircleAlert },
} as const;

function TierBadge({ tier }: { tier: Tier }) {
  const { label, tone, icon: Icon } = tiers[tier];
  return (
    <Badge tone={tone}>
      <Icon size={13} strokeWidth={2.6} aria-hidden="true" />
      {label}
    </Badge>
  );
}

export function Suppliers({ focus }: { focus?: string }) {
  const { supplier } = useWorkspace();
  const state = useApi<SuppliersData>("/api/suppliers");
  const [open, setOpen] = useState<string | null>(focus?.replace(/^overdue\./, "") ?? null);
  const score = state.data?.suppliers.find((item) => item.supplier_id === open);

  return (
    <>
      <Loaded state={state} height={640}>
        {(data) => {
          const weak = data.suppliers.filter((item) => item.tier === "at_risk");
          return (
            <>
              <div className="metrics" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <Metric
                  label="Orders on time"
                  value={percent(data.on_time_rate)}
                  note="within 2 days of the promise"
                />
                <Metric
                  label="Spend at risk"
                  value={percent(weak.reduce((sum, item) => sum + item.spend_share, 0))}
                  note={`with ${weak.length} weak suppliers`}
                />
              </div>
              <Group
                title="Scorecard"
                footer="Score out of 100: on-time delivery 50, fill rate 20, quality 20, steady lead times 10. Based on orders received in the last 12 months."
              >
                <div className="card list">
                  {data.suppliers.map((item) => (
                    <button
                      key={item.supplier_id}
                      type="button"
                      className="row"
                      onClick={() => setOpen(item.supplier_id)}
                    >
                      <span className="main grid gap-2">
                        <span className="flex items-center justify-between gap-3">
                          <span>
                            <span className="title">{supplier(item.supplier_id).name}</span>
                            <span className="detail">
                              {percent(item.on_time_rate)} on time · {percent(item.spend_share)} of spend
                            </span>
                          </span>
                          <span className="flex items-center gap-3">
                            <TierBadge tier={item.tier} />
                            <span className="num w-7 text-right text-xl font-bold">
                              {Math.round(item.score)}
                            </span>
                          </span>
                        </span>
                        <Bar share={item.score / 100} />
                      </span>
                    </button>
                  ))}
                </div>
              </Group>
            </>
          );
        }}
      </Loaded>
      {score ? (
        <Sheet title={supplier(score.supplier_id).name} onClose={() => setOpen(null)}>
          <SupplierDetail score={score} />
        </Sheet>
      ) : null}
    </>
  );
}

function SupplierDetail({ score }: { score: SupplierScore }) {
  const { supplier, product, go } = useWorkspace();
  const info = supplier(score.supplier_id);
  const delay = score.average_delay_days;
  const trend = Math.round(score.trend * 100);
  return (
    <>
      <div className="flex items-center justify-between px-1 pb-3">
        <span className="dim">
          {info.city} · {info.imported ? "Imported" : "Domestic"}
        </span>
        <TierBadge tier={score.tier} />
      </div>
      <Group
        title="On-time delivery"
        footer={
          trend === 0
            ? "The last 6 months match the 6 months before."
            : `The last 6 months are ${Math.abs(trend)} points ${trend > 0 ? "better" : "worse"} than the 6 months before.`
        }
      >
        <div className="card pad grid gap-3">
          {score.quarters.map((quarter) => (
            <div key={quarter.label} className="grid grid-cols-[72px_1fr_44px] items-center gap-3 small">
              <span className="dim">{quarter.label}</span>
              <Bar share={quarter.on_time_rate} />
              <span className="num text-right">{percent(quarter.on_time_rate)}</span>
            </div>
          ))}
        </div>
      </Group>
      <div className="card list mb-4">
        <Row
          title="Average delivery"
          end={
            Math.abs(delay) < 0.5
              ? "On the promised day"
              : `${Math.abs(delay).toFixed(1)} days ${delay > 0 ? "late" : "early"}`
          }
        />
        <Row
          title="Lead time"
          detail={`Contract says ${days(info.contract_days)}`}
          end={`${Math.round(score.lead_time_mean)} ± ${score.lead_time_sd.toFixed(1)} days`}
        />
        <Row title="Fill rate" end={percent(score.fill_rate, 1)} />
        <Row title="Defect rate" end={percent(score.defect_rate, 1)} />
        <Row title="Spend, last 12 months" end={rupees(score.spend)} />
        <Row
          title="Open orders"
          detail={score.overdue_orders ? `${score.overdue_orders} past the promised date` : undefined}
          end={score.open_orders}
        />
      </div>
      <Group title="First choice for">
        <div className="card list">
          {score.products.map((id) => (
            <Row key={id} title={product(id).name} onClick={() => go("inventory-intelligence", id)} />
          ))}
        </div>
      </Group>
      <button
        type="button"
        className="button w-full"
        onClick={() => go("risk-simulation", `supplier.${score.supplier_id}`)}
      >
        Simulate an outage
      </button>
    </>
  );
}
