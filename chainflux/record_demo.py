"""Record every API response the web app can ask for.

The static demo has no server, so it replays these responses. They come from
the real application through its real routes, for every combination of controls
the interface offers.

Usage: python -m chainflux.record_demo apps/web/demo-public/recordings.json
"""

import json
import sys
from pathlib import Path

from fastapi.testclient import TestClient

from chainflux.api.app import create_app
from chainflux.core.config import Settings


def demo_paths(catalog: dict) -> list[str]:
    paths = ["/api/catalog", "/api/overview", "/api/demand", "/api/suppliers", "/api/briefs"]
    paths.append("/api/inbound")
    places = ["all"] + [w["id"] for w in catalog["warehouses"]]
    paths += [
        f"/api/demand/{p['id']}?warehouse={place}" for p in catalog["products"] for place in places
    ]
    paths += [f"/api/inventory?service_level={level}" for level in catalog["service_levels"]]
    paths += [
        f"/api/procurement?budget={budget}&service_level={level}&priority={priority}"
        for budget in catalog["budgets"]
        for level in catalog["service_levels"]
        for priority in catalog["priorities"]
    ]
    paths += [
        f"/api/simulation?scenario={s['id']}&weeks={weeks}"
        for s in catalog["scenarios"]
        for weeks in catalog["durations"]
    ]
    return paths


def record(target: Path) -> int:
    app = create_app(
        Settings(_env_file=None, database_url="sqlite://", web_dist="", log_level="WARNING")
    )
    with TestClient(app) as client:
        catalog = client.get("/api/catalog").raise_for_status().json()
        rows = [
            {"path": path, "body": client.get(path).raise_for_status().json()}
            for path in demo_paths(catalog)
        ]
    target.parent.mkdir(parents=True, exist_ok=True)
    lines = ",\n".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in rows)
    target.write_text(f"[\n{lines}\n]\n", encoding="utf-8")
    return len(rows)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python -m chainflux.record_demo <output.json>")
    print(f"Recorded {record(Path(sys.argv[1]))} responses")
