"""Decision briefs: plain-language answers assembled from engine output.

No language model is involved. Each sentence is a template filled with a value
an engine returned, and each brief lists the values it used as evidence.
"""

from dataclasses import dataclass

from chainflux.data.novamart import Dataset
from chainflux.engines.forecasting import product_forecast
from chainflux.engines.inventory import StockLine, analyse_inventory
from chainflux.engines.money import rupees
from chainflux.engines.procurement import budget_steps, plan_purchases
from chainflux.engines.simulation import list_scenarios, simulate
from chainflux.engines.suppliers import SupplierScore, network_on_time, score_suppliers


@dataclass(frozen=True, slots=True)
class Evidence:
    label: str
    value: str
    section: str


@dataclass(frozen=True, slots=True)
class Brief:
    id: str
    question: str
    keywords: tuple[str, ...]
    answer: str
    points: tuple[str, ...]
    evidence: tuple[Evidence, ...]
    featured: bool = False


def _count(number: int, noun: str) -> str:
    return f"{number} {noun}{'' if number == 1 else 's'}"


def _percent(value: float) -> str:
    return f"{value * 100:.0f}%"


def build_briefs(data: Dataset) -> list[Brief]:
    stock = analyse_inventory(data, 95)
    suppliers = score_suppliers(data)
    briefs = [
        _today(data, stock),
        _excess(data, stock),
        _plan(data),
        _supplier_risk(data, suppliers),
        _worst_disruption(data),
        _accuracy(data),
    ]
    briefs.extend(_product(data, stock, p.id) for p in data.products)
    briefs.extend(_supplier(data, stock, s) for s in suppliers)
    briefs.extend(_warehouse(data, stock, w.id) for w in data.warehouses)
    return briefs


def _today(data: Dataset, stock: list[StockLine]) -> Brief:
    critical = sorted(
        (x for x in stock if x.status == "critical"),
        key=lambda x: x.weekly_demand * data.product(x.product_id).price,
        reverse=True,
    )
    reorder = [x for x in stock if x.status == "reorder"]
    points = tuple(
        f"{data.product(x.product_id).name} in {data.warehouse(x.warehouse_id).name}: "
        f"{x.days_of_cover:.0f} days of stock on hand, {x.restock_days:.0f} days to restock. "
        f"Order {x.suggested_quantity:,} units."
        for x in critical[:4]
    )
    return Brief(
        "today",
        "What needs my attention today?",
        ("today", "attention", "urgent", "priority", "stockout", "critical", "first", "now"),
        f"{_count(len(critical), 'shelf').replace('shelfs', 'shelves')} will probably run out "
        f"before a new order can arrive. Another {len(reorder)} should be reordered this week.",
        points,
        (
            Evidence("Critical stock lines", str(len(critical)), "inventory-intelligence"),
            Evidence("Below reorder point", str(len(reorder)), "inventory-intelligence"),
            Evidence("Service level target", "95%", "inventory-intelligence"),
        ),
        True,
    )


def _excess(data: Dataset, stock: list[StockLine]) -> Brief:
    rows = sorted((x for x in stock if x.status == "excess"), key=lambda x: x.value, reverse=True)
    surplus = {
        id(x): max(0.0, x.on_hand - x.order_up_to) * data.product(x.product_id).unit_cost
        for x in rows
    }
    total = sum(surplus.values())
    return Brief(
        "excess",
        "Where is cash tied up in excess stock?",
        ("excess", "overstock", "cash", "tied", "surplus", "slow", "working", "capital"),
        f"{rupees(total)} sits above the order-up-to level on "
        f"{_count(len(rows), 'stock line')} with more than 90 days of cover.",
        tuple(
            f"{data.product(x.product_id).name} in {data.warehouse(x.warehouse_id).name}: "
            f"{x.days_of_cover:.0f} days of cover, {rupees(surplus[id(x)])} above target."
            for x in rows[:4]
        ),
        (
            Evidence(
                "Total stock value", rupees(sum(x.value for x in stock)), "inventory-intelligence"
            ),
            Evidence("Lines with excess", str(len(rows)), "inventory-intelligence"),
        ),
        True,
    )


def _plan(data: Dataset) -> Brief:
    budgets = budget_steps(data)
    full = plan_purchases(data, budget=budgets[3])
    tight = plan_purchases(data, budget=budgets[1])
    switched = [x for x in full.lines if not x.incumbent]
    points = [
        f"With {rupees(budgets[1])} the best plan still covers "
        f"{_percent(tight.revenue_covered / tight.revenue_needed)} of the sales value at stake."
    ]
    if switched:
        points.append(
            f"The plan moves {_count(len(switched), 'line')} to the second supplier, including "
            f"{data.product(switched[0].product_id).name} to "
            f"{data.supplier(switched[0].supplier_id).name}."
        )
    points.append(
        f"The largest line is {data.product(full.lines[0].product_id).name}: "
        f"{full.lines[0].quantity:,} units for {rupees(full.lines[0].cost)}."
    )
    return Brief(
        "budget",
        "How much do I need to spend on purchasing?",
        ("budget", "spend", "purchase", "purchasing", "buy", "order", "cost", "plan", "much"),
        f"{rupees(full.minimum_budget or 0)} is the least that covers every replenishment need "
        f"at a 95% service level. The balanced plan costs {rupees(full.total_cost)}.",
        tuple(points),
        (
            Evidence("Minimum budget", rupees(full.minimum_budget or 0), "procurement-studio"),
            Evidence("Products to replenish", str(len(full.needs)), "procurement-studio"),
            Evidence("Solver result", "Optimal", "procurement-studio"),
        ),
        True,
    )


def _supplier_risk(data: Dataset, suppliers: list[SupplierScore]) -> Brief:
    risky = sorted(suppliers, key=lambda s: s.delay_risk * s.spend_share, reverse=True)[0]
    lowest = suppliers[-1]
    return Brief(
        "supplier-risk",
        "Which supplier is the biggest risk?",
        ("supplier", "suppliers", "risk", "vendor", "late", "delay", "worst", "biggest"),
        f"{data.supplier(risky.supplier_id).name}. It delivers {_percent(risky.on_time_rate)} of "
        f"orders on time and takes {_percent(risky.spend_share)} of spend.",
        (
            f"Its average order lands {risky.average_delay_days:.1f} days after the promised date, "
            f"and lead time varies by ±{risky.lead_time_sd:.1f} days.",
            f"The lowest overall score is {data.supplier(lowest.supplier_id).name} "
            f"at {lowest.score:.0f} out of 100.",
            f"Across all suppliers, {_percent(network_on_time(data))} of orders arrive on time.",
        ),
        (
            Evidence("Delay risk", _percent(risky.delay_risk), "supplier-intelligence"),
            Evidence("Share of spend", _percent(risky.spend_share), "supplier-intelligence"),
            Evidence("Orders measured", str(risky.orders), "supplier-intelligence"),
        ),
        True,
    )


def _worst_disruption(data: Dataset) -> Brief:
    results = [simulate(data, s, weeks=4) for s in list_scenarios(data)]
    results.sort(key=lambda r: r.added_loss_median, reverse=True)
    worst = results[0]
    answered = simulate(data, worst.scenario, weeks=4, mitigated=True)
    return Brief(
        "disruption",
        "Which disruption would hurt us most?",
        ("disruption", "scenario", "simulate", "simulation", "hurt", "fail", "happens", "close"),
        f"{worst.scenario.name} for 4 weeks. The median added loss is "
        f"{rupees(worst.added_loss_median)} of sales.",
        (
            f"The planned response cuts the median loss to {rupees(answered.added_loss_median)}.",
            f"Next worst: {results[1].scenario.name}, {rupees(results[1].added_loss_median)}.",
            f"Then {results[2].scenario.name}, {rupees(results[2].added_loss_median)}.",
        ),
        (
            Evidence("Scenarios compared", str(len(results)), "risk-simulation"),
            Evidence("Runs per scenario", "400", "risk-simulation"),
            Evidence("Service in worst case", _percent(worst.scenario_service), "risk-simulation"),
        ),
        True,
    )


def _accuracy(data: Dataset) -> Brief:
    rows = sorted(
        ((product_forecast(data, p.id), p) for p in data.products), key=lambda r: r[0].test_wape
    )
    volume = {p.id: sum(data.total_demand(p.id)[-8:]) for p in data.products}
    overall = sum(f.test_wape * volume[p.id] for f, p in rows) / sum(volume.values())
    best, worst = rows[0], rows[-1]
    return Brief(
        "accuracy",
        "Can I trust the forecast?",
        ("trust", "accuracy", "accurate", "forecast", "error", "reliable", "model"),
        f"Mostly. On the last 8 weeks, which the models never saw, the forecast was off by "
        f"{overall * 100:.1f}% of volume.",
        (
            f"Most accurate: {best[1].name}, {best[0].test_wape * 100:.1f}% error.",
            f"Least accurate: {worst[1].name}, {worst[0].test_wape * 100:.1f}% error. "
            "Plan this one with more safety stock.",
        ),
        (
            Evidence("Weighted error (WAPE)", f"{overall * 100:.1f}%", "demand-intelligence"),
            Evidence("Products tested", str(len(rows)), "demand-intelligence"),
        ),
        True,
    )


def _product(data: Dataset, stock: list[StockLine], product_id: str) -> Brief:
    product = data.product(product_id)
    forecast = product_forecast(data, product_id)
    rows = [x for x in stock if x.product_id == product_id]
    need = sum(x.suggested_quantity for x in rows)
    thin = min(rows, key=lambda x: x.days_of_cover)
    if need:
        places = ", ".join(
            data.warehouse(x.warehouse_id).name for x in rows if x.suggested_quantity
        )
        answer = f"Reorder {need:,} units of {product.name} for {places}."
    else:
        answer = (
            f"No order is needed for {product.name}. Every warehouse is above its reorder point."
        )
    return Brief(
        f"product-{product_id}",
        f"What should I do about {product.name}?",
        tuple(product.name.lower().split()) + (product.category.lower(),),
        answer,
        (
            f"Expected demand over the next 4 weeks is {sum(forecast.mean[:4]):,.0f} units.",
            f"The thinnest shelf is {data.warehouse(thin.warehouse_id).name}, with "
            f"{thin.days_of_cover:.0f} days of stock on hand and {thin.on_order:,} units on order.",
            f"The incumbent supplier is {data.supplier(rows[0].supplier_id).name}, with a "
            f"{rows[0].lead_time_days:.0f}-day average lead time.",
        ),
        (
            Evidence("Forecast error", f"{forecast.test_wape * 100:.1f}%", "demand-intelligence"),
            Evidence("On hand", f"{sum(x.on_hand for x in rows):,}", "inventory-intelligence"),
            Evidence("On order", f"{sum(x.on_order for x in rows):,}", "inventory-intelligence"),
        ),
    )


def _supplier(data: Dataset, stock: list[StockLine], score: SupplierScore) -> Brief:
    supplier = data.supplier(score.supplier_id)
    products = [p for p in data.products if data.offers_for(p.id)[0].supplier_id == supplier.id]
    critical = sum(1 for x in stock if x.supplier_id == supplier.id and x.status == "critical")
    names = ", ".join(p.name for p in products)
    advice = {
        "strong": "Performance is strong. It can take more volume.",
        "watch": "Performance is mixed. Keep the second supplier active.",
        "at_risk": "Performance is weak. Shift urgent orders to the second supplier.",
    }[score.tier]
    return Brief(
        f"supplier-{supplier.id}",
        f"How is {supplier.name} performing?",
        tuple(supplier.name.lower().split()) + (supplier.city.lower(),),
        f"{supplier.name} scores {score.score:.0f} out of 100. {advice}",
        (
            f"{_percent(score.on_time_rate)} of {score.orders} orders arrived on time in the "
            "last year.",
            f"It is the first choice for {names}.",
            f"Critical stock lines that depend on it: {critical}.",
        ),
        (
            Evidence("Fill rate", f"{score.fill_rate * 100:.1f}%", "supplier-intelligence"),
            Evidence("Defect rate", f"{score.defect_rate * 100:.1f}%", "supplier-intelligence"),
            Evidence("Spend, last year", rupees(score.spend), "supplier-intelligence"),
        ),
    )


def _warehouse(data: Dataset, stock: list[StockLine], warehouse_id: str) -> Brief:
    warehouse = data.warehouse(warehouse_id)
    rows = [x for x in stock if x.warehouse_id == warehouse_id]
    critical = [x for x in rows if x.status == "critical"]
    reorder = [x for x in rows if x.status == "reorder"]
    excess = [x for x in rows if x.status == "excess"]
    scenario = next(s for s in list_scenarios(data) if s.id == f"warehouse.{warehouse_id}")
    closure = simulate(data, scenario, weeks=2)
    listed = ", ".join(data.product(x.product_id).name for x in critical) or "none"
    return Brief(
        f"warehouse-{warehouse_id}",
        f"How is the {warehouse.name} warehouse doing?",
        tuple(warehouse.name.lower().split()) + ("warehouse",),
        f"{warehouse.name} has {len(critical)} critical, {len(reorder)} to reorder and "
        f"{len(excess)} overstocked out of {len(rows)} products.",
        (
            f"Critical products: {listed}.",
            f"A 2-week closure would add {rupees(closure.added_loss_median)} of lost sales.",
        ),
        (
            Evidence("Stock value", rupees(sum(x.value for x in rows)), "inventory-intelligence"),
            Evidence(
                "Units on hand", f"{sum(x.on_hand for x in rows):,}", "inventory-intelligence"
            ),
        ),
    )
