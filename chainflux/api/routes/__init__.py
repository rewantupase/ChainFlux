"""HTTP routes."""

from fastapi import APIRouter

from chainflux.api.routes.decisions import router as decisions_router
from chainflux.api.routes.health import router as health_router
from chainflux.api.routes.platform import router as platform_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(platform_router)
api_router.include_router(decisions_router)
