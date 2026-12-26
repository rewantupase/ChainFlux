"""HTTP tests for the analytical and decision endpoints."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from chainflux.api.app import create_app
from chainflux.core.config import Settings
from chainflux.domain.sections import SectionId
from fastapi.testclient import TestClient


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    app = create_app(Settings(database_url="sqlite://", web_dist=""))
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="module")
def catalog(client: TestClient) -> dict:
    return client.get("/api/catalog").json()


def test_catalog_offers_budgets_on_both_sides_of_the_minimum(
    client: TestClient, catalog: dict
) -> None:
    statuses = [
        client.get("/api/procurement", params={"budget": budget}).json()["status"]
        for budget in catalog["budgets"]
    ]
    assert statuses[0] == "budget_infeasible"
    assert statuses[-1] == "optimal"


def test_overview_agrees_with_inventory(client: TestClient) -> None:
    overview = client.get("/api/overview").json()
    inventory = client.get("/api/inventory").json()
    critical = [x for x in inventory["lines"] if x["status"] == "critical"]
    assert overview["lines_at_risk"] == len(critical)
    assert overview["stock_value"] == inventory["total_value"]
    assert sum(overview["status_counts"].values()) == overview["lines_total"]


def test_alerts_and_evidence_link_to_real_sections(client: TestClient) -> None:
    sections = {section.value for section in SectionId}
    assert {a["section"] for a in client.get("/api/overview").json()["alerts"]} <= sections
    for brief in client.get("/api/briefs").json():
        assert {e["section"] for e in brief["evidence"]} <= sections


def test_warehouse_history_adds_up_to_the_total(client: TestClient, catalog: dict) -> None:
    total = client.get("/api/demand/p-buds").json()["history"]
    parts = [
        client.get("/api/demand/p-buds", params={"warehouse": w["id"]}).json()["history"]
        for w in catalog["warehouses"]
    ]
    assert total == [sum(week) for week in zip(*parts, strict=True)]


def test_inbound_lists_every_open_order_in_arrival_order(client: TestClient, catalog: dict) -> None:
    rows = client.get("/api/inbound").json()
    suppliers = client.get("/api/suppliers").json()["suppliers"]
    assert len(rows) == sum(s["open_orders"] for s in suppliers)
    assert sum(r["overdue"] for r in rows) == sum(s["overdue_orders"] for s in suppliers)
    assert [r["expected"] for r in rows] == sorted(r["expected"] for r in rows)
    assert all(r["expected"] >= catalog["as_of"] for r in rows)


def test_simulation_returns_both_responses(client: TestClient) -> None:
    body = client.get("/api/simulation", params={"scenario": "port", "weeks": 6}).json()
    assert (
        body["with_response"]["added_loss_median"] < body["without_response"]["added_loss_median"]
    )


@pytest.mark.parametrize(
    ("path", "status"),
    [
        ("/api/demand/nope", 404),
        ("/api/demand/p-buds?warehouse=nope", 404),
        ("/api/simulation?scenario=nope", 404),
        ("/api/simulation?scenario=port&weeks=99", 422),
        ("/api/inventory?service_level=100", 422),
        ("/api/procurement?budget=-5", 422),
        ("/api/procurement?budget=100&priority=luck", 422),
    ],
)
def test_bad_input_is_rejected(client: TestClient, path: str, status: int) -> None:
    response = client.get(path)
    assert response.status_code == status
    assert response.json()["error"]["message"]


def test_decision_lifecycle(client: TestClient) -> None:
    path = "/api/decisions/p-buds.s-saigon"
    saved = client.put(path, json={"status": "approved", "quantity": 2050})
    assert saved.status_code == 200
    assert saved.json()["cost"] == 2050 * 855  # contracted price, set by the server

    client.put(path, json={"status": "held", "quantity": 2050})
    rows = client.get("/api/decisions").json()
    assert [(r["id"], r["status"]) for r in rows] == [("p-buds.s-saigon", "held")]

    assert client.delete(path).status_code == 204
    assert client.get("/api/decisions").json() == []
    assert client.delete(path).status_code == 404


def test_decision_validation(client: TestClient) -> None:
    body = {"status": "approved", "quantity": 1}
    assert client.put("/api/decisions/nope", json=body).status_code == 404
    below = client.put("/api/decisions/p-buds.s-saigon", json=body)
    assert below.json()["error"]["code"] == "below_minimum_order"
    assert (
        client.put(
            "/api/decisions/p-buds.s-saigon", json={"status": "maybe", "quantity": 2000}
        ).status_code
        == 422
    )


def test_decisions_survive_a_restart(tmp_path: Path) -> None:
    settings = Settings(database_url=f"sqlite:///{tmp_path / 'test.db'}", web_dist="")
    with TestClient(create_app(settings)) as first:
        first.put("/api/decisions/p-fan.s-malwa", json={"status": "approved", "quantity": 100})
    with TestClient(create_app(settings)) as second:
        assert second.get("/api/decisions").json()[0]["id"] == "p-fan.s-malwa"


def test_built_web_app_is_served_beside_the_api(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("<title>ChainFlux</title>")
    settings = Settings(database_url="sqlite://", web_dist=str(tmp_path))
    with TestClient(create_app(settings)) as web:
        assert "ChainFlux" in web.get("/").text
        assert web.get("/health").json()["status"] == "ok"
        assert web.get("/missing").json()["error"]["code"] == "not_found"
