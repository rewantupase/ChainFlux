"""Demand forecasting with honest error reporting.

Four simple models compete on a validation window. The winner is then scored on
a later test window that played no part in choosing it, so the published error
is out-of-sample. Prediction intervals come from those same observed errors.
"""

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from functools import lru_cache

from chainflux.data.novamart import Dataset

SEASON = 52
HORIZON = 12
STEP = 4  # each backtest origin predicts this many weeks
VALIDATION_ORIGINS = (24, 20, 16, 12)  # weeks before the end of history
TEST_ORIGINS = (8, 4)
Z80 = 1.2816

Model = Callable[[Sequence[float], int], list[float]]


def seasonal_indices(history: Sequence[float]) -> list[float]:
    """Multiplicative week-of-year indices, smoothed across neighbouring weeks."""
    ratios: list[list[float]] = [[] for _ in range(SEASON)]
    for index in range(len(history)):
        start = max(0, min(index - SEASON // 2, len(history) - SEASON))
        window = history[start : start + SEASON]
        level = sum(window) / len(window)
        if level > 0:
            ratios[index % SEASON].append(history[index] / level)
    raw = [sum(items) / len(items) if items else 1.0 for items in ratios]
    smooth = [
        sum(raw[(slot + offset) % SEASON] for offset in range(-2, 3)) / 5 for slot in range(SEASON)
    ]
    mean = sum(smooth) / SEASON
    return [max(value / mean, 0.05) if mean else 1.0 for value in smooth]


def moving_average(history: Sequence[float], horizon: int) -> list[float]:
    window = history[-8:]
    return [sum(window) / len(window)] * horizon


def seasonal_naive(history: Sequence[float], horizon: int) -> list[float]:
    return [float(history[len(history) - SEASON + step % SEASON]) for step in range(horizon)]


def _smooth(series: Sequence[float], alpha: float, beta: float, damping: float) -> list[float]:
    """Return [level, trend] after damped Holt smoothing."""
    level = sum(series[:8]) / 8
    trend = 0.0
    for value in series:
        previous = level
        level = alpha * value + (1 - alpha) * (level + damping * trend)
        trend = beta * (level - previous) + (1 - beta) * damping * trend
    return [level, trend]


def damped_trend(history: Sequence[float], horizon: int) -> list[float]:
    level, trend = _smooth(history, 0.3, 0.05, 0.9)
    output, carry = [], 0.0
    for step in range(1, horizon + 1):
        carry += 0.9**step
        output.append(max(0.0, level + trend * carry))
    return output


def seasonal_trend(history: Sequence[float], horizon: int) -> list[float]:
    indices = seasonal_indices(history)
    clean = [value / indices[i % SEASON] for i, value in enumerate(history)]
    level, trend = _smooth(clean, 0.15, 0.03, 0.95)
    output, carry = [], 0.0
    for step in range(1, horizon + 1):
        carry += 0.95**step
        slot = (len(history) + step - 1) % SEASON
        output.append(max(0.0, (level + trend * carry) * indices[slot]))
    return output


MODELS: dict[str, tuple[str, Model]] = {
    "seasonal-trend": ("Seasonal trend", seasonal_trend),
    "damped-trend": ("Damped trend", damped_trend),
    "moving-average": ("8-week average", moving_average),
    "seasonal-naive": ("Same week last year", seasonal_naive),
}


def backtest(
    series: Sequence[float], model: Model, origins: Sequence[int]
) -> list[tuple[float, float]]:
    """Rolling-origin (actual, predicted) pairs. Each origin sees only its past."""
    pairs: list[tuple[float, float]] = []
    for origin in origins:
        cut = len(series) - origin
        predicted = model(series[:cut], STEP)
        pairs.extend(zip(series[cut : cut + STEP], predicted, strict=True))
    return pairs


def wape(pairs: Sequence[tuple[float, float]]) -> float:
    actual = sum(a for a, _ in pairs)
    return sum(abs(a - p) for a, p in pairs) / actual if actual else 0.0


def bias(pairs: Sequence[tuple[float, float]]) -> float:
    actual = sum(a for a, _ in pairs)
    return (sum(p for _, p in pairs) - actual) / actual if actual else 0.0


@dataclass(frozen=True, slots=True)
class ModelScore:
    id: str
    name: str
    validation_wape: float
    test_wape: float


@dataclass(frozen=True, slots=True)
class Forecast:
    model_id: str
    model_name: str
    test_wape: float
    test_bias: float
    weekly_sigma: float
    mean: tuple[float, ...]
    low: tuple[float, ...]
    high: tuple[float, ...]
    scores: tuple[ModelScore, ...]


def forecast_series(series: Sequence[float], horizon: int = HORIZON) -> Forecast:
    if len(series) < 2 * SEASON + max(VALIDATION_ORIGINS):
        raise ValueError("At least 128 weeks of history are required")
    scores = []
    for model_id, (name, model) in MODELS.items():
        scores.append(
            ModelScore(
                model_id,
                name,
                wape(backtest(series, model, VALIDATION_ORIGINS)),
                wape(backtest(series, model, TEST_ORIGINS)),
            )
        )
    best = min(scores, key=lambda item: item.validation_wape)
    model = MODELS[best.id][1]
    test_pairs = backtest(series, model, TEST_ORIGINS)
    pairs = backtest(series, model, VALIDATION_ORIGINS + TEST_ORIGINS)
    sigma = math.sqrt(sum((a - p) ** 2 for a, p in pairs) / len(pairs))
    mean = model(series, horizon)
    # Errors were measured up to 4 weeks out, so the band widens beyond that.
    spread = [Z80 * sigma * math.sqrt(1 + max(0, step - STEP) / HORIZON) for step in range(horizon)]
    return Forecast(
        model_id=best.id,
        model_name=best.name,
        test_wape=best.test_wape,
        test_bias=bias(test_pairs),
        weekly_sigma=sigma,
        mean=tuple(mean),
        low=tuple(max(0.0, m - s) for m, s in zip(mean, spread, strict=True)),
        high=tuple(m + s for m, s in zip(mean, spread, strict=True)),
        scores=tuple(sorted(scores, key=lambda item: item.validation_wape)),
    )


@lru_cache(maxsize=512)
def _cached(series: tuple[int, ...]) -> Forecast:
    return forecast_series(series)


def product_forecast(data: Dataset, product_id: str) -> Forecast:
    return _cached(data.total_demand(product_id))


def location_forecast(data: Dataset, product_id: str, warehouse_id: str) -> Forecast:
    return _cached(data.demand[(product_id, warehouse_id)])
