"""Engine tests. They check behaviour and invariants, not generated figures."""

import math
from dataclasses import replace
from itertools import pairwise

import pytest
from chainflux.data.novamart import Dataset, load_novamart
from chainflux.engines.briefs import build_briefs
from chainflux.engines.forecasting import (
    bias,
    forecast_series,
    product_forecast,
    seasonal_indices,
    seasonal_naive,
    wape,
)
from chainflux.engines.inventory import analyse_inventory, mean_over, safety_stock
from chainflux.engines.money import rupees
from chainflux.engines.procurement import PRIORITIES, plan_purchases, replenishment_needs
from chainflux.engines.simulation import list_scenarios, simulate
from chainflux.engines.suppliers import score_suppliers


@pytest.fixture(scope="module")
def data() -> Dataset:
    return load_novamart()


# Data


def test_dataset_is_reproducible(data: Dataset) -> None:
    again = load_novamart.__wrapped__()
    assert again.demand == data.demand
    assert again.orders == data.orders
    assert again.on_hand == data.on_hand


# Forecasting


def test_error_measures_match_hand_calculation() -> None:
    pairs = [(100.0, 90.0), (50.0, 70.0)]
    assert wape(pairs) == pytest.approx(30 / 150)
    assert bias(pairs) == pytest.approx(10 / 150)
    assert wape([(0.0, 5.0)]) == 0


def test_flat_series_is_forecast_flat_with_no_error() -> None:
    forecast = forecast_series([40] * 156)
    assert forecast.test_wape == pytest.approx(0, abs=1e-9)
    assert all(value == pytest.approx(40) for value in forecast.mean)


def test_seasonal_series_selects_a_seasonal_model() -> None:
    series = [100 + 60 * math.sin(2 * math.pi * week / 52) for week in range(156)]
    forecast = forecast_series(series)
    assert forecast.model_id.startswith("seasonal")
    assert forecast.test_wape < 0.05


def test_seasonal_naive_repeats_last_year() -> None:
    assert seasonal_naive(list(range(104)), 3) == [52, 53, 54]


def test_seasonal_indices_average_to_one() -> None:
    values = seasonal_indices([10 + week % 52 for week in range(156)])
    assert sum(values) / 52 == pytest.approx(1)


def test_forecast_needs_enough_history() -> None:
    with pytest.raises(ValueError):
        forecast_series([10] * 60)


def test_model_is_chosen_on_validation_error_not_test_error(data: Dataset) -> None:
    for product in data.products:
        forecast = product_forecast(data, product.id)
        best = min(forecast.scores, key=lambda s: s.validation_wape)
        assert forecast.model_id == best.id
        assert forecast.test_wape == best.test_wape


def test_interval_surrounds_the_mean(data: Dataset) -> None:
    forecast = product_forecast(data, "p-buds")
    for low, mean, high in zip(forecast.low, forecast.mean, forecast.high, strict=True):
        assert 0 <= low <= mean <= high


# Inventory


def test_safety_stock_formula() -> None:
    assert safety_stock(2, 4, 10, 5, 0) == pytest.approx(20)
    assert safety_stock(2, 4, 10, 0, 1) == pytest.approx(20)


def test_mean_over_handles_partial_weeks_and_long_horizons() -> None:
    assert mean_over((10.0, 20.0), 1.5) == pytest.approx(20)
    assert mean_over((10.0, 20.0), 4) == pytest.approx(70)


def test_stock_status_and_order_quantity_agree(data: Dataset) -> None:
    lines = analyse_inventory(data, 95)
    assert len(lines) == len(data.products) * len(data.warehouses)
    for line in lines:
        assert (line.suggested_quantity > 0) == (line.status in {"critical", "reorder"})
        assert line.suggested_quantity % data.product(line.product_id).pack_size == 0
        if line.suggested_quantity:
            assert line.position + line.suggested_quantity >= line.order_up_to


def test_higher_service_level_never_lowers_safety_stock(data: Dataset) -> None:
    low, high = analyse_inventory(data, 90), analyse_inventory(data, 99)
    assert all(b.safety_stock >= a.safety_stock for a, b in zip(low, high, strict=True))


# Suppliers


def test_supplier_measures_are_consistent(data: Dataset) -> None:
    scores = score_suppliers(data)
    assert len(scores) == len(data.suppliers)
    assert sum(s.spend_share for s in scores) == pytest.approx(1)
    assert all(a.score >= b.score for a, b in pairwise(scores))
    for score in scores:
        assert 0 <= score.on_time_rate <= 1
        assert 0 <= score.score <= 100


# Procurement


def _check_plan(data: Dataset, plan, budget: int) -> None:
    offers = {f"{o.product_id}.{o.supplier_id}": o for o in data.offers}
    capacity = {s.id: s.weekly_capacity for s in data.suppliers}
    used: dict[str, int] = {}
    for line in plan.lines:
        assert line.quantity >= offers[line.id].min_order
        assert line.quantity % data.product(line.product_id).pack_size == 0
        used[line.supplier_id] = used.get(line.supplier_id, 0) + line.quantity
    assert all(quantity <= capacity[key] for key, quantity in used.items())
    assert plan.total_cost == sum(line.cost for line in plan.lines) <= budget


@pytest.mark.parametrize("priority", PRIORITIES)
def test_full_budget_covers_every_need(data: Dataset, priority: str) -> None:
    plan = plan_purchases(data, budget=100_000_000, priority=priority)
    assert plan.status == "optimal"
    assert plan.short == {}
    assert plan.revenue_covered == plan.revenue_needed
    _check_plan(data, plan, 100_000_000)


def test_minimum_budget_is_exact(data: Dataset) -> None:
    minimum = plan_purchases(data, budget=100_000_000).minimum_budget
    assert minimum is not None
    assert plan_purchases(data, budget=minimum).status == "optimal"
    assert plan_purchases(data, budget=minimum - 1).status == "budget_infeasible"


def test_tight_budget_says_infeasible_and_stays_inside_it(data: Dataset) -> None:
    plan = plan_purchases(data, budget=10_000_000)
    assert plan.status == "budget_infeasible"
    assert plan.short
    assert 0 < plan.revenue_covered < plan.revenue_needed
    _check_plan(data, plan, 10_000_000)


def test_zero_budget_buys_nothing(data: Dataset) -> None:
    plan = plan_purchases(data, budget=0)
    assert plan.lines == ()
    assert len(plan.short) == len(plan.needs)


def test_supplier_capacity_can_make_the_problem_infeasible(data: Dataset) -> None:
    small = replace(data, suppliers=tuple(replace(s, weekly_capacity=100) for s in data.suppliers))
    plan = plan_purchases(small, budget=100_000_000)
    assert plan.status == "capacity_infeasible"
    assert plan.minimum_budget is None
    _check_plan(small, plan, 100_000_000)


def test_reliability_priority_never_raises_delay_exposure(data: Dataset) -> None:
    def exposure(priority: str) -> float:
        lines = plan_purchases(data, budget=100_000_000, priority=priority).lines
        return sum(x.cost * x.delay_risk for x in lines) / sum(x.cost for x in lines)

    assert exposure("reliability") <= exposure("cost")


def test_needs_match_inventory(data: Dataset) -> None:
    lines = analyse_inventory(data, 95)
    assert sum(n.quantity for n in replenishment_needs(lines)) == sum(
        x.suggested_quantity for x in lines
    )


# Simulation


def test_simulation_is_repeatable(data: Dataset) -> None:
    scenario = list_scenarios(data)[0]
    assert simulate(data, scenario, weeks=4) == simulate(data, scenario, weeks=4)


def test_longer_disruption_hurts_more(data: Dataset) -> None:
    for scenario in list_scenarios(data):
        short = simulate(data, scenario, weeks=2).added_loss_median
        long = simulate(data, scenario, weeks=6).added_loss_median
        assert long >= short, scenario.id


def test_simulated_rates_are_valid_and_match_before_the_event(data: Dataset) -> None:
    for scenario in list_scenarios(data):
        result = simulate(data, scenario, weeks=4)
        assert all(0 <= x <= 1 for x in result.scenario_fill + result.baseline_fill)
        assert result.scenario_fill[0] == pytest.approx(result.baseline_fill[0])
        assert result.added_loss_low <= result.added_loss_median <= result.added_loss_high


def test_closed_warehouse_is_the_only_one_losing_sales(data: Dataset) -> None:
    scenario = next(s for s in list_scenarios(data) if s.id == "warehouse.bom")
    assert [x.id for x in simulate(data, scenario, weeks=4).warehouses] == ["bom"]


# Briefs


def test_briefs_are_unique_and_carry_evidence(data: Dataset) -> None:
    briefs = build_briefs(data)
    assert len({b.id for b in briefs}) == len(briefs)
    assert all(b.evidence and b.points and b.keywords for b in briefs)


def test_rupee_formatting() -> None:
    assert rupees(24_318_465) == "₹2.43 Cr"
    assert rupees(450_000) == "₹4.5 L"
    assert rupees(-950) == "-₹950"
