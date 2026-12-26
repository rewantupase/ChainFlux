"""Liveness endpoint.

The database check runs a real query. Redis is reported as not configured
because it is not installed or connected.
"""

from fastapi import APIRouter

from chainflux.api.deps import SettingsDep, StoreDep
from chainflux.api.schemas.health import HealthChecks, HealthDependencies, HealthResponse
from chainflux.core.config import Settings

router = APIRouter(tags=["health"])


def build_health(settings: Settings, database_ok: bool) -> HealthResponse:
    return HealthResponse(
        status="ok" if database_ok else "degraded",
        service=settings.app_name,
        version=settings.api_version,
        environment=settings.environment,
        checks=HealthChecks(api="ok"),
        dependencies=HealthDependencies(
            database="ok" if database_ok else "unavailable", redis="not_configured"
        ),
    )


@router.get("/health", response_model=HealthResponse)
def health(settings: SettingsDep, store: StoreDep) -> HealthResponse:
    return build_health(settings, store.is_available())
