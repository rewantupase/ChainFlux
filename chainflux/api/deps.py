"""Shared FastAPI dependencies."""

from typing import Annotated

from fastapi import Depends, Request

from chainflux.core.config import Settings
from chainflux.data.novamart import Dataset, load_novamart
from chainflux.data.store import DecisionStore


def get_request_settings(request: Request) -> Settings:
    settings = getattr(request.app.state, "settings", None)
    if not isinstance(settings, Settings):
        raise RuntimeError("Application settings were not initialised")
    return settings


def get_store(request: Request) -> DecisionStore:
    return request.app.state.store


SettingsDep = Annotated[Settings, Depends(get_request_settings)]
StoreDep = Annotated[DecisionStore, Depends(get_store)]
DatasetDep = Annotated[Dataset, Depends(load_novamart)]
