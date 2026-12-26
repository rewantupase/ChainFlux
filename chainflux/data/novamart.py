"""Synthetic operating records for NovaMart, the fictional demo enterprise.

Everything here is generated from a fixed seed, so every run, test and recorded
demo sees identical records. The engines only read the records. They never read
the parameters used to generate them.
"""

import math
from dataclasses import dataclass, field
from datetime import date, timedelta
from functools import lru_cache
from random import Random

SEED = 20261221
AS_OF = date(2026, 12, 21)
HISTORY_WEEKS = 156


@dataclass(frozen=True, slots=True)
class Warehouse:
    id: str
    name: str
    share: float


@dataclass(frozen=True, slots=True)
class Supplier:
    id: str
    name: str
    city: str
    imported: bool
    contract_days: int
    weekly_capacity: int


@dataclass(frozen=True, slots=True)
class Product:
    id: str
    name: str
    category: str
    unit_cost: int
    price: int
    pack_size: int


@dataclass(frozen=True, slots=True)
class Offer:
    product_id: str
    supplier_id: str
    unit_cost: int
    min_order: int


@dataclass(frozen=True, slots=True)
class PurchaseOrder:
    id: str
    supplier_id: str
    product_id: str
    warehouse_id: str
    ordered: date
    promised: date
    received: date | None
    quantity: int
    quantity_received: int
    quantity_defective: int


@dataclass(frozen=True, slots=True)
class Dataset:
    as_of: date
    warehouses: tuple[Warehouse, ...]
    suppliers: tuple[Supplier, ...]
    products: tuple[Product, ...]
    offers: tuple[Offer, ...]
    orders: tuple[PurchaseOrder, ...]
    # (product, warehouse) -> weekly units, oldest first
    demand: dict[tuple[str, str], tuple[int, ...]] = field(repr=False)
    on_hand: dict[tuple[str, str], int] = field(repr=False)

    def product(self, product_id: str) -> Product:
        return next(item for item in self.products if item.id == product_id)

    def supplier(self, supplier_id: str) -> Supplier:
        return next(item for item in self.suppliers if item.id == supplier_id)

    def warehouse(self, warehouse_id: str) -> Warehouse:
        return next(item for item in self.warehouses if item.id == warehouse_id)

    def offers_for(self, product_id: str) -> tuple[Offer, ...]:
        """Offers for a product. The first is the incumbent supplier."""
        return tuple(item for item in self.offers if item.product_id == product_id)

    def total_demand(self, product_id: str) -> tuple[int, ...]:
        rows = [self.demand[(product_id, w.id)] for w in self.warehouses]
        return tuple(sum(week) for week in zip(*rows, strict=True))

    def week_starts(self) -> tuple[date, ...]:
        first = self.as_of - timedelta(weeks=HISTORY_WEEKS)
        return tuple(first + timedelta(weeks=i) for i in range(HISTORY_WEEKS))


WAREHOUSES = (
    Warehouse("blr", "Bengaluru", 0.31),
    Warehouse("bom", "Mumbai", 0.28),
    Warehouse("del", "Delhi NCR", 0.26),
    Warehouse("ccu", "Kolkata", 0.15),
)

SUPPLIERS = (
    Supplier("s-aravalli", "Aravalli Mobiles", "Noida", False, 14, 2600),
    Supplier("s-pearl", "Pearl Delta Devices", "Shenzhen", True, 35, 3200),
    Supplier("s-deccan", "Deccan Audio Works", "Hyderabad", False, 14, 3400),
    Supplier("s-hanseong", "Hanseong Display", "Incheon", True, 42, 900),
    Supplier("s-konkan", "Konkan Computing", "Pune", False, 21, 1100),
    Supplier("s-saigon", "Saigon Components", "Ho Chi Minh City", True, 28, 4200),
    Supplier("s-cauvery", "Cauvery Electricals", "Chennai", False, 10, 3600),
    Supplier("s-malwa", "Malwa Appliances", "Indore", False, 18, 1000),
)

# product, weekly base units, annual trend, festive lift, summer lift, noise
_CATALOGUE = (
    (
        Product("p-nova-5g", "Nova X5 5G Phone", "Phones", 14200, 17999, 10),
        210,
        0.14,
        0.9,
        0.0,
        0.13,
    ),
    (Product("p-lite", "Nova Lite Phone", "Phones", 7100, 8999, 10), 260, -0.06, 0.6, 0.0, 0.12),
    (Product("p-tab", "Slate 11 Tablet", "Computing", 15800, 20999, 5), 62, 0.10, 0.5, 0.15, 0.18),
    (Product("p-laptop", "AeroBook 14", "Computing", 41500, 51990, 5), 48, 0.12, 0.45, 0.2, 0.17),
    (
        Product("p-monitor", "ClearView 27 Monitor", "Computing", 10900, 14499, 5),
        54,
        0.08,
        0.3,
        0.0,
        0.2,
    ),
    (Product("p-tv43", "Vista 43 TV", "Television", 18600, 24990, 5), 88, 0.05, 1.3, 0.0, 0.17),
    (Product("p-tv55", "Vista 55 TV", "Television", 31400, 41990, 5), 46, 0.18, 1.5, 0.0, 0.2),
    (Product("p-buds", "Pulse Buds", "Audio", 940, 1799, 50), 720, 0.22, 0.7, 0.0, 0.14),
    (
        Product("p-headset", "Pulse Studio Headphones", "Audio", 3100, 4999, 20),
        150,
        0.09,
        0.5,
        0.0,
        0.17,
    ),
    (Product("p-speaker", "Boom Go Speaker", "Audio", 1450, 2499, 20), 280, 0.04, 0.8, 0.1, 0.16),
    (Product("p-watch", "Orbit Watch", "Wearables", 2300, 3999, 20), 240, 0.16, 0.65, 0.0, 0.18),
    (
        Product("p-charger", "65W GaN Charger", "Accessories", 720, 1499, 50),
        640,
        0.2,
        0.35,
        0.0,
        0.12,
    ),
    (
        Product("p-power", "20K Power Bank", "Accessories", 980, 1799, 50),
        460,
        0.07,
        0.4,
        0.12,
        0.14,
    ),
    (
        Product("p-router", "Mesh Wi-Fi Router", "Networking", 2650, 3999, 20),
        120,
        0.06,
        0.2,
        0.0,
        0.19,
    ),
    (Product("p-fan", "Breeze Smart Fan", "Home", 2100, 3299, 10), 190, 0.08, -0.1, 1.5, 0.15),
    (Product("p-purifier", "PureAir Purifier", "Home", 6900, 9999, 5), 66, 0.11, 0.9, -0.45, 0.2),
)

# product -> (supplier, cost relative to list, minimum order). First is the incumbent.
_SOURCING: dict[str, tuple[tuple[str, float, int], ...]] = {
    "p-nova-5g": (("s-aravalli", 1.0, 100), ("s-pearl", 0.96, 400)),
    "p-lite": (("s-aravalli", 1.0, 100), ("s-pearl", 0.93, 400)),
    "p-tab": (("s-pearl", 1.0, 100), ("s-konkan", 1.07, 40)),
    "p-laptop": (("s-konkan", 1.0, 40), ("s-pearl", 0.97, 100)),
    "p-monitor": (("s-hanseong", 1.0, 60), ("s-konkan", 1.05, 40)),
    "p-tv43": (("s-hanseong", 1.0, 80), ("s-malwa", 1.04, 50)),
    "p-tv55": (("s-hanseong", 1.0, 60), ("s-malwa", 1.06, 40)),
    "p-buds": (("s-deccan", 1.0, 500), ("s-saigon", 0.91, 1000)),
    "p-headset": (("s-deccan", 1.0, 100), ("s-saigon", 0.94, 300)),
    "p-speaker": (("s-deccan", 1.0, 200), ("s-saigon", 0.95, 400)),
    "p-watch": (("s-pearl", 1.0, 200), ("s-saigon", 1.02, 200)),
    "p-charger": (("s-saigon", 1.0, 500), ("s-cauvery", 1.08, 200)),
    "p-power": (("s-saigon", 1.0, 500), ("s-cauvery", 1.06, 200)),
    "p-router": (("s-saigon", 1.0, 200), ("s-konkan", 1.09, 60)),
    "p-fan": (("s-cauvery", 1.0, 100), ("s-malwa", 1.03, 100)),
    "p-purifier": (("s-malwa", 1.0, 50), ("s-cauvery", 1.05, 50)),
}

# supplier -> mean delay days, delay spread, short-ship rate, defect rate, delay drift per year
_BEHAVIOUR = {
    "s-aravalli": (0.2, 1.8, 0.01, 0.006, 0.0),
    "s-pearl": (3.0, 5.0, 0.02, 0.012, 2.5),
    "s-deccan": (0.6, 2.2, 0.015, 0.011, -0.5),
    "s-hanseong": (5.0, 6.5, 0.02, 0.005, 3.0),
    "s-konkan": (1.0, 2.6, 0.03, 0.009, 0.0),
    "s-saigon": (2.2, 4.2, 0.05, 0.021, -1.0),
    "s-cauvery": (-0.4, 1.4, 0.008, 0.007, 0.0),
    "s-malwa": (2.4, 3.4, 0.045, 0.016, 0.8),
}

# Weeks of stock held above lead-time demand. Uneven on purpose: some shelves run
# thin and some are overfull, which is what the inventory engine has to find.
_COVER_WEEKS = (0.4, 3.4, 2.4, 4.6, 7.5, 1.1, 3.0, 15.0, 2.0, 3.8, 0.8, 5.2, 2.8, 3.3)


def _season(day: date, festive: float, summer: float) -> float:
    """Festive peak around late October and summer peak around early May."""

    def bump(peak: float, width: float) -> float:
        gap = abs(day.timetuple().tm_yday - peak)
        gap = min(gap, 365 - gap)
        return math.exp(-((gap / width) ** 2))

    return max(0.2, 1 + festive * bump(298, 26) + summer * bump(125, 38))


def _build_demand(rng: Random, as_of: date) -> dict[tuple[str, str], tuple[int, ...]]:
    demand: dict[tuple[str, str], tuple[int, ...]] = {}
    first = as_of - timedelta(weeks=HISTORY_WEEKS)
    for product, base, trend, festive, summer, noise in _CATALOGUE:
        shared = [rng.gauss(0, noise * 0.6) for _ in range(HISTORY_WEEKS)]
        for warehouse in WAREHOUSES:
            tilt = rng.uniform(0.88, 1.12)
            weeks = []
            for index in range(HISTORY_WEEKS):
                day = first + timedelta(weeks=index)
                level = base * warehouse.share * tilt * (1 + trend * (index - 78) / 52)
                shock = math.exp(shared[index] + rng.gauss(0, noise * 0.8))
                weeks.append(max(0, round(level * _season(day, festive, summer) * shock)))
            demand[(product.id, warehouse.id)] = tuple(weeks)
    return demand


def _build_orders(
    rng: Random, as_of: date, demand: dict[tuple[str, str], tuple[int, ...]]
) -> tuple[PurchaseOrder, ...]:
    suppliers = {item.id: item for item in SUPPLIERS}
    orders: list[PurchaseOrder] = []
    number = 24000
    for product, *_ in _CATALOGUE:
        sources = _SOURCING[product.id]
        for w_index, warehouse in enumerate(WAREHOUSES):
            weekly = demand[(product.id, warehouse.id)]
            for week in range(52 + w_index % 4, HISTORY_WEEKS, 4):
                supplier_id = sources[0][0] if rng.random() < 0.8 else sources[1][0]
                supplier = suppliers[supplier_id]
                delay, spread, short, defect, drift = _BEHAVIOUR[supplier_id]
                ordered = as_of - timedelta(weeks=HISTORY_WEEKS - week, days=-rng.randint(0, 4))
                promised = ordered + timedelta(days=supplier.contract_days)
                years = (week - 104) / 52
                slip = round(rng.gauss(delay + drift * years, spread))
                received = promised + timedelta(days=max(slip, -5))
                packs = max(1, round(sum(weekly[max(0, week - 4) : week]) / product.pack_size))
                quantity = packs * product.pack_size
                arrived = received <= as_of
                filled = quantity
                if arrived and rng.random() < 0.3:
                    filled = round(quantity * (1 - rng.uniform(0, short * 6)))
                bad = sum(1 for _ in range(filled) if rng.random() < defect) if arrived else 0
                number += 1
                orders.append(
                    PurchaseOrder(
                        id=f"PO-{number}",
                        supplier_id=supplier_id,
                        product_id=product.id,
                        warehouse_id=warehouse.id,
                        ordered=ordered,
                        promised=promised,
                        received=received if arrived else None,
                        quantity=quantity,
                        quantity_received=filled if arrived else 0,
                        quantity_defective=bad,
                    )
                )
    return tuple(sorted(orders, key=lambda item: (item.ordered, item.id)))


@lru_cache(maxsize=1)
def load_novamart() -> Dataset:
    rng = Random(SEED)
    products = tuple(row[0] for row in _CATALOGUE)
    demand = _build_demand(rng, AS_OF)
    orders = _build_orders(rng, AS_OF, demand)
    offers = tuple(
        Offer(product.id, supplier_id, round(product.unit_cost * factor), minimum)
        for product in products
        for supplier_id, factor, minimum in _SOURCING[product.id]
    )
    on_hand: dict[tuple[str, str], int] = {}
    for index, (product_id, warehouse_id) in enumerate(demand):
        recent = demand[(product_id, warehouse_id)][-8:]
        cover = _COVER_WEEKS[index % len(_COVER_WEEKS)] * rng.uniform(0.85, 1.15)
        on_hand[(product_id, warehouse_id)] = round(sum(recent) / 8 * cover)
    return Dataset(
        as_of=AS_OF,
        warehouses=WAREHOUSES,
        suppliers=SUPPLIERS,
        products=products,
        offers=offers,
        orders=orders,
        demand=demand,
        on_hand=on_hand,
    )
