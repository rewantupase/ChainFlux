"""Approve or hold lines of a purchase plan."""

from fastapi import APIRouter, Response

from chainflux.api.deps import DatasetDep, StoreDep
from chainflux.api.errors import AppError
from chainflux.api.schemas.platform import DecisionIn, DecisionOut
from chainflux.data.store import Decision

router = APIRouter(prefix="/api/decisions", tags=["decisions"])


@router.get("", response_model=list[DecisionOut])
def list_decisions(store: StoreDep) -> list[Decision]:
    return store.all()


@router.put("/{line_id}", response_model=DecisionOut)
def save_decision(line_id: str, body: DecisionIn, store: StoreDep, data: DatasetDep) -> Decision:
    # The price comes from the contracted offer, never from the client.
    offer = next((o for o in data.offers if f"{o.product_id}.{o.supplier_id}" == line_id), None)
    if offer is None:
        raise AppError("Unknown plan line", status_code=404, code="not_found")
    if body.quantity < offer.min_order:
        raise AppError(
            f"The supplier's minimum order is {offer.min_order} units",
            status_code=422,
            code="below_minimum_order",
        )
    return store.save(
        id=line_id,
        product_id=offer.product_id,
        supplier_id=offer.supplier_id,
        quantity=body.quantity,
        cost=body.quantity * offer.unit_cost,
        status=body.status,
    )


@router.delete("/{line_id}", status_code=204)
def remove_decision(line_id: str, store: StoreDep) -> Response:
    if not store.remove(line_id):
        raise AppError("No decision is recorded for this line", status_code=404, code="not_found")
    return Response(status_code=204)
