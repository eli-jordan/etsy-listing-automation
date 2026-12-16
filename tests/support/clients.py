"""In-memory vendor clients behind ``create_app``'s ``clients=`` seam.

:class:`FakeClients` holds one fake per vendor client, and its
:meth:`~FakeClients.factories` answer with whichever fake it holds *when
asked*, so a test can swap one after the app is built -- the ``client``
fixture builds the app before the test body says what Etsy should report.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from etsy_listings.core.ai.host import CliHost
from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.clients.etsy.fakes import (
    FakeEtsyListingClient,
    FakeEtsyReceiptClient,
    FakeEtsyReviewClient,
    FakeEtsyShopClient,
)
from etsy_listings.core.clients.etsy.listings import EtsyListingClient
from etsy_listings.core.clients.etsy.market import EtsyMarketClient
from etsy_listings.core.clients.etsy.shops import EtsyShopClient
from etsy_listings.core.clients.printify import CatalogClient, PrintifyClient, PrintifyOrderClient
from etsy_listings.core.clients.printify.fakes import (
    FakeCatalogClient,
    FakePrintifyClient,
    FakePrintifyOrderClient,
)

from tests.support.cli_host import ScriptedCliHost, Upscaler


def _empty_catalog() -> CatalogClient:
    return FakeCatalogClient([], {}, {})


@dataclass
class FakeClients:
    """The fakes a host builds its clients from. ``etsy_market`` is ``None``
    by default: a workspace with no Etsy app key, as the fixture is."""

    etsy_listing: EtsyListingClient = field(default_factory=FakeEtsyListingClient)
    etsy_shop: EtsyShopClient = field(default_factory=FakeEtsyShopClient)
    printify: PrintifyClient = field(default_factory=FakePrintifyClient)
    printify_orders: FakePrintifyOrderClient = field(default_factory=FakePrintifyOrderClient)
    catalog: CatalogClient = field(default_factory=_empty_catalog)
    etsy_market: EtsyMarketClient | None = None
    etsy_receipts: FakeEtsyReceiptClient = field(default_factory=FakeEtsyReceiptClient)
    etsy_reviews: FakeEtsyReviewClient = field(default_factory=FakeEtsyReviewClient)
    uploads: dict[str, bytes] = field(default_factory=dict)
    """Buyer uploads by URL; a URL not here fails as a missing upload would."""
    cli_host: CliHost = field(
        default_factory=lambda: ScriptedCliHost(managed={("-i",): Upscaler()})
    )
    """Only the upscaler, which every saved design goes through; a test that starts a design
    run scripts ``t3``."""
    real_printify_orders: PrintifyOrderClient | None = None
    """Printify's real orders in place of ``printify_orders``: the e2e layer's opt-in order."""

    def factories(self) -> ClientFactories:
        return ClientFactories(
            etsy_listing=lambda _root: self.etsy_listing,
            etsy_shop=lambda _root: self.etsy_shop,
            printify=lambda _workspace: self.printify,
            printify_orders=lambda _workspace: self.real_printify_orders or self.printify_orders,
            catalog=lambda _workspace: self.catalog,
            etsy_market=lambda _workspace: self.etsy_market,
            etsy_receipts=lambda _root: self.etsy_receipts,
            etsy_reviews=lambda _root: self.etsy_reviews,
            etsy_upload=lambda url: self.uploads[url],
            cli_host=self.cli_host,
        )
