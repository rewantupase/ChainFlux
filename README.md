# ChainFlux

Supply chain planning in one app: forecast demand, find stock about to run out, plan purchases inside a budget, and test disruptions before they happen. The interface is frosted glass over rendered stone shapes, mostly black and white with one violet accent, and works on phones, tablets and desktops, in light and dark.

The demo company, NovaMart, is fictional. Its records are generated from a fixed seed. Every figure in the app is computed from those records by the engines below.

## Run it

You need Python 3.13 and Node 22.

```sh
python3.13 -m venv .venv
.venv/bin/pip install -e ".[dev]"
(cd apps/web && npm install && npm run build)
.venv/bin/chainflux-api
```

Open http://127.0.0.1:8000. The API serves the built web app, and the API reference is at `/docs`.

To work on the interface with live reload, keep the API running and start `npm run dev` in `apps/web`, then open http://127.0.0.1:5173.

## What it does

| Section | What you get | How it is computed |
| --- | --- | --- |
| Command Center | Sales outlook, alerts, stock health | Combines the engines below |
| Demand | 12-week forecasts by product and warehouse | Four models compete on a validation window. The error shown comes from 8 later weeks held back from that choice |
| Inventory | Reorder points, safety stock, order quantities | Safety stock from demand and lead-time variation at the chosen service level |
| Suppliers | Scorecards and delay risk | Measured from purchase orders received in the last 12 months |
| Procurement | A purchase plan to approve, hold or copy as CSV | Mixed-integer optimisation (HiGHS) with budgets, minimum orders, pack sizes and supplier capacity. It says when a budget is infeasible and gives the minimum that works |
| Risk Lab | 14 disruptions, with and without a response | 400-run Monte Carlo simulation. Each run is paired with a baseline using the same random demand |
| Ask ChainFlux | Answers with the evidence behind them | Templates filled from engine results and matched by keyword. No language model |

## Layout

```
chainflux/data      NovaMart  records and the decision store (SQLite)
chainflux/engines   Forecasting, inventory, suppliers, procurement, simulation, briefs
chainflux/api       FastAPI routes and response contracts
apps/web            React and TypeScript interface
tests/backend       Engine and API tests
```

To use real data, build a `Dataset` (see `chainflux/data/novamart.py`) from your own records and return it from the `DatasetDep` dependency. The briefs route and the workspace name still refer to NovaMart directly, so change those too.

## Test

```sh
.venv/bin/ruff check chainflux tests && .venv/bin/pytest
(cd apps/web && npm test && npm run build)
```

## Static demo

The demo is the same interface replaying recorded API responses, so it needs no server. Decisions are kept in the browser.

```sh
.venv/bin/python -m chainflux.record_demo apps/web/demo-public/recordings.json
(cd apps/web && npm run build:demo)
```

Host `apps/web/dist-demo` anywhere that serves static files.

## Limits

- There is no sign-in, so do not expose the API to the internet as it is.
- Approving an order records the decision. It does not send anything to a supplier.
- Settings are listed in `.env.example`.
