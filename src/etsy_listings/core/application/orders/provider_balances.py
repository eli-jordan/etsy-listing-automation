"""The image providers' balances as the design agent last saw them. The app can't read Kittl
itself: the custom-order-design skill reads it through Kittl's tools and passes it to
``kie_designs.py order``, which records it with Kie's credits in the run's ``providers.json``.
The newest such record, across order and samples runs, is what Admin shows."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Final

from pydantic import BaseModel, ConfigDict, ValidationError

from etsy_listings.core.config.secrets import Secrets
from etsy_listings.core.orders.runs import SAMPLES_RUNS_DIR
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import read_bytes_retrying
from etsy_listings.core.workspace.workspace import Workspace

PROVIDERS_FILE: Final = "providers.json"
"""What ``kie_designs.py order`` writes in the run folder."""


class KittlSeen(BaseModel):
    model_config = ConfigDict(frozen=True)

    remaining: float
    """Monthly credits left."""
    expires: datetime | None = None
    """When they renew."""


class KieSeen(BaseModel):
    model_config = ConfigDict(frozen=True)

    credits: float


class ProvidersSeen(BaseModel):
    model_config = ConfigDict(frozen=True)

    seen_at: datetime
    kittl: KittlSeen | None = None
    kie: KieSeen | None = None
    providers: list[str] = []
    """The order the run chose."""
    reason: str = ""


def last_seen(workspace: Workspace) -> ProvidersSeen | None:
    """The newest record; an unreadable one is skipped."""
    seen = [record for path in _records(workspace) if (record := _read(path))]
    return max(seen, key=lambda record: record.seen_at, default=None)


def kie_key_set(workspace: Workspace) -> bool:
    return Secrets.load(workspace.root / layout.ENV_FILE).kie_api_key is not None


def _records(workspace: Workspace) -> list[Path]:
    found = list(workspace.orders_dir().glob(f"*/{layout.ORDER_RUNS_DIR}/*/{PROVIDERS_FILE}"))
    for name in workspace.listing_directory_names():
        runs = workspace.listing_samples_dir(name) / SAMPLES_RUNS_DIR
        found += runs.glob(f"*/{PROVIDERS_FILE}")
    return found


def _read(path: Path) -> ProvidersSeen | None:
    try:
        return ProvidersSeen.model_validate_json(read_bytes_retrying(path))
    except (OSError, ValidationError):
        return None
