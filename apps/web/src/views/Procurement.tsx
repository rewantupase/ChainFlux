import { Check, CircleAlert, CircleCheck, Pause } from "lucide-react";
import { useState } from "react";

import type { Decision, Plan, PlanLine, Priority } from "../api/types";
import { useApi } from "../api/useApi";
import { Bar } from "../components/charts";
import { Badge, Group, Loaded, ProductTile, Row, Segmented, Sheet } from "../components/ui";
import { useWorkspace } from "../context";
import { days, percent, rupees, toCsv, units } from "../format";

const priorityNames: Record<Priority, string> = {
  cost: "Lowest cost",
  balanced: "Balanced",
  reliability: "Reliable",
};

function budgetLabel(value: number): string {
  return value >= 1e7 ? `₹${Number((value / 1e7).toFixed(2))} Cr` : `₹${value / 1e5} L`;
}

export function Procurement() {
  const { catalog, product, supplier, decisions, decide, notify } = useWorkspace();
  const [budget, setBudget] = useState(catalog.budgets[3] ?? catalog.budgets[0] ?? 0);
  const [level, setLevel] = useState(95);
  const [priority, setPriority] = useState<Priority>("balanced");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const state = useApi<Plan>(
    `/api/procurement?budget=${budget}&service_level=${level}&priority=${priority}`,
  );
  const decided = new Map(decisions.map((item) => [item.id, item]));
  const line = state.data?.lines.find((item) => item.id === open);

  const copy = async (plan: Plan) => {
    const text = toCsv([
      ["Product", "Supplier", "Units", "Unit cost (INR)", "Cost (INR)", "Decision"],
      ...plan.lines.map((item) => [
        product(item.product_id).name,
        supplier(item.supplier_id).name,
        item.quantity,
        item.unit_cost,
        item.cost,
        decided.get(item.id)?.status ?? "undecided",
      ]),
    ]);
    try {
      await navigator.clipboard.writeText(text);
      notify("Plan copied as CSV");
    } catch {
      notify("The browser blocked copying");
    }
  };

  return (
    <>
      <div className="grid gap-4 mb-5 md:grid-cols-2">
        <div className="md:col-span-2">
          <Segmented
            label="Budget"
            options={catalog.budgets.map((value) => ({ value, label: budgetLabel(value) }))}
            value={budget}
            onChange={setBudget}
          />
        </div>
        <Segmented
          label="Priority"
          options={catalog.priorities.map((value) => ({ value, label: priorityNames[value] }))}
          value={priority}
          onChange={setPriority}
        />
        <Segmented
          label="Service level target"
          options={catalog.service_levels.map((value) => ({ value, label: `${value}%` }))}
          value={level}
          onChange={setLevel}
        />
      </div>
      <Loaded state={state} height={640}>
        {(plan) => {
          const full = plan.status === "optimal";
          const share = plan.revenue_needed ? plan.revenue_covered / plan.revenue_needed : 1;
          const short = plan.needs.filter((need) => need.short > 0);
          const waiting = plan.lines.filter(
            (item) => decided.get(item.id)?.quantity !== item.quantity,
          );
          return (
            <>
              <div className="card black pad mb-5">
                <div className="flex items-start gap-3">
                  {full ? (
                    <CircleCheck className="flex-none" color="var(--green)" aria-hidden="true" />
                  ) : (
                    <CircleAlert className="flex-none" color="var(--red)" aria-hidden="true" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-2xl font-medium leading-tight tracking-[-0.035em]">
                      {full
                        ? `Everything is covered for ${rupees(plan.total_cost)}`
                        : plan.status === "budget_infeasible"
                          ? "This budget cannot cover every need"
                          : "Suppliers cannot cover every need"}
                    </p>
                    <p className="dim mt-1">
                      {full
                        ? `${rupees(plan.budget - plan.total_cost)} of the budget is left.`
                        : plan.minimum_budget !== null
                          ? `Full cover needs at least ${rupees(plan.minimum_budget)}. This is the best plan for ${rupees(plan.budget)}.`
                          : "Their combined capacity is too small at any budget. This is the best plan available."}
                    </p>
                  </div>
                </div>
                <div className="mt-4 grid gap-2">
                  <div className="flex justify-between small">
                    <span className="dim">Sales value protected</span>
                    <span className="num font-semibold">
                      {percent(share)} of {rupees(plan.revenue_needed)}
                    </span>
                  </div>
                  <Bar share={share} />
                </div>
              </div>

              <Group
                title={`Orders (${plan.lines.length})`}
                action={
                  <button type="button" className="link" onClick={() => void copy(plan)}>
                    Copy as CSV
                  </button>
                }
              >
                <div className="card list">
                  {plan.lines.map((item) => (
                    <Row
                      key={item.id}
                      icon={<ProductTile category={product(item.product_id).category} />}
                      title={product(item.product_id).name}
                      detail={`${units(item.quantity)} from ${supplier(item.supplier_id).name}`}
                      end={
                        <span className="grid justify-items-end gap-1">
                          {rupees(item.cost)}
                          <DecisionBadge decision={decided.get(item.id)} line={item} />
                        </span>
                      }
                      onClick={() => setOpen(item.id)}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className="button w-full mt-4"
                  disabled={busy || waiting.length === 0}
                  onClick={async () => {
                    setBusy(true);
                    await decide(waiting, "approved");
                    setBusy(false);
                  }}
                >
                  {waiting.length
                    ? `Approve ${waiting.length} ${waiting.length === 1 ? "order" : "orders"}`
                    : "Every order is decided"}
                </button>
              </Group>

              {short.length ? (
                <Group title="Left short">
                  <div className="card list">
                    {short.map((need) => (
                      <Row
                        key={need.product_id}
                        icon={<ProductTile category={product(need.product_id).category} />}
                        title={product(need.product_id).name}
                        detail={`Needs ${units(need.quantity)} units`}
                        end={`${units(need.short)} short`}
                      />
                    ))}
                  </div>
                </Group>
              ) : null}
            </>
          );
        }}
      </Loaded>
      {line ? (
        <Sheet title={product(line.product_id).name} onClose={() => setOpen(null)}>
          <OrderDetail line={line} decision={decided.get(line.id)} />
        </Sheet>
      ) : null}
    </>
  );
}

function DecisionBadge({ decision, line }: { decision?: Decision; line: PlanLine }) {
  if (!decision) {
    return null;
  }
  if (decision.quantity !== line.quantity) {
    return <Badge tone="orange">Quantity changed</Badge>;
  }
  return decision.status === "approved" ? (
    <Badge tone="green">
      <Check size={13} strokeWidth={3} aria-hidden="true" />
      Approved
    </Badge>
  ) : (
    <Badge>
      <Pause size={12} strokeWidth={3} aria-hidden="true" />
      On hold
    </Badge>
  );
}

function OrderDetail({ line, decision }: { line: PlanLine; decision?: Decision }) {
  const { supplier, decide, undecide } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };
  return (
    <>
      <div className="flex items-center justify-between px-1 pb-3">
        <span className="dim">{supplier(line.supplier_id).name}</span>
        <DecisionBadge decision={decision} line={line} />
      </div>
      <div className="card list mb-4">
        <Row title="Quantity" end={`${units(line.quantity)} units`} />
        <Row title="Unit cost" end={rupees(line.unit_cost)} />
        <Row title="Total" end={rupees(line.cost)} />
        <Row title="Average lead time" end={days(line.lead_time_days)} />
        <Row title="Chance of late delivery" end={percent(line.delay_risk)} />
        <Row title="Source" end={line.incumbent ? "First-choice supplier" : "Second supplier"} />
      </div>
      {decision && decision.quantity !== line.quantity ? (
        <p className="dim small px-1 pb-4">
          You {decision.status === "approved" ? "approved" : "held"} {units(decision.quantity)} units
          under different settings. Decide again to use this quantity.
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          className="button gray"
          disabled={busy}
          onClick={() => void run(() => decide([line], "held"))}
        >
          Hold
        </button>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void run(() => decide([line], "approved"))}
        >
          Approve
        </button>
      </div>
      {decision ? (
        <button
          type="button"
          className="link mt-3 w-full text-center"
          disabled={busy}
          onClick={() => void run(() => undecide(line.id))}
        >
          Clear decision
        </button>
      ) : null}
    </>
  );
}
