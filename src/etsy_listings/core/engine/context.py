from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from pathlib import Path

from etsy_listings.core.clients.etsy.listings import EtsyDeployClient
from etsy_listings.core.clients.etsy.models import Listing as EtsyListing
from etsy_listings.core.clients.etsy.shopcatalog import EtsyShopCatalog
from etsy_listings.core.clients.printify.protocol import CatalogClient, PrintifyClient
from etsy_listings.core.workspace.workspace import Workspace


class MissingClientError(RuntimeError):
    """Not user-facing: ``plan`` blocks an unconfigured workspace before any
    ``apply``, so only a wrongly wired run gets here."""

    def __init__(self, service: str) -> None:
        super().__init__(
            f"this run has no {service} client, so a stage that needs one cannot run. "
            f"That is a wiring bug, not a configuration problem."
        )


Swatch = tuple[int, int, int]
"""An 8-bit sRGB colour a sink may render next to an event. Structured, not an
ANSI escape baked into the message: the CLI colours it, the UI's SSE
serialiser sends it as JSON, and a log file gets neither."""


@dataclass(frozen=True)
class Event:
    message: str
    swatches: tuple[Swatch, ...] = ()


EventSink = Callable[[Event], None]


def _noop_sink(_event: Event) -> None:
    return None


@dataclass
class RunContext:
    workspace: Workspace
    catalog: CatalogClient
    printify: PrintifyClient | None = None
    """``plan`` runs without a token for a workspace that only renders mockups."""
    etsy: EtsyDeployClient | None = None
    """``plan`` runs for a workspace that has never signed in to Etsy."""
    on_event: EventSink = field(default=_noop_sink)
    rewrites: Mapping[Path, Path | None] = field(default_factory=dict)
    """Files an earlier stage will rewrite, each mapped to a file already
    holding the new bytes (``None`` when none exists yet): a later stage reading
    the original at plan time reads what is about to be replaced."""
    _shop_catalogs: dict[int, EtsyShopCatalog] | None = field(default=None, repr=False)
    """Per-run Etsy shop catalogue cache (enabled by :meth:`with_run_caches`)."""
    _plan_listings: dict[int, EtsyListing | None] | None = field(default=None, repr=False)
    """Per-``build_plan`` Etsy listing read cache, populated with ``include_images=True`` so
    lifecycle, listing and media stages share one ``GET /listings/{id}`` round trip."""

    def with_run_caches(self) -> RunContext:
        """A context sharing shop-level Etsy lookups across one batch run's listings."""
        return self if self._shop_catalogs is not None else replace(self, _shop_catalogs={})

    def with_plan_reads(self) -> RunContext:
        """A context deduplicating read-only ``GET /listings/{id}`` calls within one plan."""
        return replace(self, _plan_listings={})

    def shop_catalog(self, shop_id: int) -> EtsyShopCatalog:
        client = self.require_etsy()
        if self._shop_catalogs is None:
            return EtsyShopCatalog(client, shop_id)
        catalog = self._shop_catalogs.get(shop_id)
        if catalog is None:
            catalog = EtsyShopCatalog(client, shop_id)
            self._shop_catalogs[shop_id] = catalog
        return catalog

    def read_etsy_listing(
        self, listing_id: int, *, include_images: bool = False
    ) -> EtsyListing | None:
        client = self.require_etsy()
        if self._plan_listings is None:
            return client.get_listing(listing_id, include_images=include_images)
        if listing_id not in self._plan_listings:
            # Always request images once so lifecycle, listing and media share one GET.
            self._plan_listings[listing_id] = client.get_listing(listing_id, include_images=True)
        return self._plan_listings[listing_id]

    def emit(self, message: str, *, swatches: Sequence[Swatch] = ()) -> None:
        self.on_event(Event(message=message, swatches=tuple(swatches)))

    def with_event_sink(self, sink: EventSink) -> RunContext:
        current = self.on_event

        def emit(event: Event) -> None:
            current(event)
            sink(event)

        return replace(self, on_event=emit)

    def require_printify(self) -> PrintifyClient:
        if self.printify is None:
            raise MissingClientError("Printify")
        return self.printify

    def require_etsy(self) -> EtsyDeployClient:
        if self.etsy is None:
            raise MissingClientError("Etsy")
        return self.etsy
