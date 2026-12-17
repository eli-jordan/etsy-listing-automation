"""What a workspace can talk to, and when it is asked for a credential.

The two rules this module exists to hold in one place, both of which used to
be re-decided at four call sites:

- a credential is resolved when it is *used*, never when a client is built, so
  a workspace that has only ever rendered mockups can still `plan`;
- a missing Etsy sign-in is an ordinary state (``None``), not a failure.

Two of these tests lived in ``test_unlock_command.py``, under a section header
admitting they were about something else.
"""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest

from etsy_listings.core import connections
from etsy_listings.core.clients.etsy.listings import HttpEtsyListingClient
from etsy_listings.core.clients.etsy.market import EtsyMarketClient, HttpEtsyMarketClient
from etsy_listings.core.clients.etsy.transport import BASE_URL as ETSY_BASE_URL
from etsy_listings.core.clients.printify import Blueprint, CachedCatalogClient, FakeCatalogClient
from etsy_listings.core.config.secrets import MissingCredentialError
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.sqlite import cache_db
from etsy_listings.core.workspace.workspace import Workspace

KEY_PAIR = "ETSY_KEYSTRING=test-keystring\nETSY_SHARED_SECRET=test-secret\n"


def _env(root: Path, contents: str) -> None:
    (root / layout.ENV_FILE).write_text(contents, encoding="utf-8")


# ------------------------------------------------------------------ Printify


def test_a_printify_transport_does_not_need_a_token_to_exist(workspace_root: Path) -> None:
    """The fixture workspace has no ``.env`` at all. `plan` builds a catalog
    client it may never call, so demanding a token here would fail every
    workspace that has not needed one yet."""
    workspace = Workspace.discover(root_override=workspace_root)

    assert connections.catalog_client(workspace) is not None
    assert connections.printify_client(workspace) is not None


def test_the_token_is_demanded_at_the_moment_it_is_used(workspace_root: Path) -> None:
    """And when it is missing, it is reported by name and file rather than as
    a raw 401 out of httpx."""
    transport = connections.printify_transport(workspace_root)

    with pytest.raises(MissingCredentialError):
        transport.get("/v1/shops.json")


# ---------------------------------------------------------------------- Etsy


def test_no_etsy_credentials_are_demanded_until_a_request(workspace_root: Path) -> None:
    """`plan`/`apply` in a workspace that has never run `auth etsy` must not be
    made to configure it just to render mockups or write to Printify -- the
    same reasoning the Printify token already gets."""
    assert connections.etsy_app_key(workspace_root) is None
    transport = connections.etsy_transport(workspace_root)
    assert connections.etsy_listing_client(workspace_root) is not None
    with pytest.raises(MissingCredentialError):
        transport.get("/v3/application/openapi-ping")


def test_etsy_credentials_present_build_a_real_client(workspace_root: Path) -> None:
    _env(workspace_root, KEY_PAIR)

    assert isinstance(connections.etsy_listing_client(workspace_root), HttpEtsyListingClient)


def test_half_a_key_pair_reads_as_absent(workspace_root: Path) -> None:
    """`auth etsy` captures both halves in one step, so a lone keystring is an
    interrupted capture -- and the remedy is the one a blocked stage already
    names. Erroring here would fail a `plan` that only wanted to render."""
    _env(workspace_root, "ETSY_KEYSTRING=test-keystring\n")

    assert connections.etsy_app_key(workspace_root) is None
    assert connections.etsy_listing_client(workspace_root) is not None


def test_the_token_store_is_the_one_in_this_workspace(workspace_root: Path) -> None:
    """Where the rotating refresh token lives is this module's answer, not
    four modules' -- ``.auth/`` beside the workspace, never the repo."""
    store = connections.etsy_token_store(workspace_root)

    assert store.path == workspace_root / layout.AUTH_DIR / layout.ETSY_TOKENS_FILE


def test_a_store_can_be_built_for_a_workspace_with_no_credentials(workspace_root: Path) -> None:
    """`auth --check` builds one to answer "what have I got?", which must not
    require having anything. The keystring is resolved inside the refresh."""
    assert connections.etsy_token_store(workspace_root).load() is None


# ------------------------------------------------------------------- the run


def test_a_run_context_carries_every_client_a_stage_might_ask_for(workspace_root: Path) -> None:
    """One context serves every phase: the stages that need a client they do
    not have report themselves blocked, rather than the run failing to start."""
    workspace = Workspace.discover(root_override=workspace_root)

    ctx = connections.run_context(workspace)

    assert ctx.workspace is workspace
    assert ctx.catalog is not None
    assert ctx.printify is not None
    assert ctx.etsy is not None


def test_a_run_can_borrow_credentials_without_borrowing_the_workspace_cache(
    workspace_root: Path, tmp_path: Path
) -> None:
    """The E2E layer deploys a disposable workspace through credentials from
    a configured one. Its catalog state still belongs to the disposable
    workspace: no stale user cache is read or written."""
    workspace = Workspace.discover(root_override=workspace_root)
    expected = Blueprint(
        id=706,
        title="Unisex Garment-Dyed T-shirt",
        brand="Comfort Colors",
        model="1717",
    )
    CachedCatalogClient(FakeCatalogClient([expected], {}, {}), cache_db(workspace)).blueprints()
    assert not workspace.catalog_cache_dir().exists()
    credentials_root = tmp_path / "credentials"
    credentials_root.mkdir()
    _env(credentials_root, KEY_PAIR)

    ctx = connections.run_context(workspace, credentials_root=credentials_root)

    assert ctx.catalog.blueprints() == [expected]
    assert isinstance(ctx.etsy, HttpEtsyListingClient)


def test_the_shop_client_looks_up_without_a_bearer_when_nobody_signed_in(
    workspace_root: Path,
) -> None:
    _env(workspace_root, KEY_PAIR)
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"count": 0, "results": []})

    client = connections.etsy_shop_client(
        workspace_root,
        http=httpx.Client(transport=httpx.MockTransport(handler), base_url=ETSY_BASE_URL),
    )
    assert client.find_shops("NaturallyInked") == []

    assert "authorization" not in seen[0].headers


# ------------------------------------------------------------ Etsy market


def _market_over(root: Path, seen: list[httpx.Request]) -> EtsyMarketClient | None:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"count": 0, "results": []})

    return connections.etsy_market_client(
        root, http=httpx.Client(transport=httpx.MockTransport(handler), base_url=ETSY_BASE_URL)
    )


def test_market_connection_reads_the_key_pair_at_each_request(workspace_root: Path) -> None:
    seen: list[httpx.Request] = []
    client = _market_over(workspace_root, seen)
    assert client is not None
    with pytest.raises(MissingCredentialError):
        client.search_active("hiking shirt")
    assert seen == []
    _env(workspace_root, KEY_PAIR)
    client.search_active("hiking shirt")
    _env(workspace_root, "ETSY_KEYSTRING=rotated\nETSY_SHARED_SECRET=new-secret\n")
    client.search_active("hiking shirt")
    assert [request.headers["x-api-key"] for request in seen] == [
        "test-keystring:test-secret",
        "rotated:new-secret",
    ]


def test_the_market_client_needs_only_the_key_pair_not_a_sign_in(workspace_root: Path) -> None:
    """Every market call is unscoped. A workspace with a key pair and no
    sign-in can research the market -- nothing asks the token store."""
    _env(workspace_root, KEY_PAIR)
    seen: list[httpx.Request] = []

    client = _market_over(workspace_root, seen)
    assert isinstance(client, HttpEtsyMarketClient)
    client.search_active("hiking shirt")

    assert seen[0].headers["x-api-key"] == "test-keystring:test-secret"
    assert "authorization" not in seen[0].headers


def test_the_market_client_never_spends_a_refresh_token(workspace_root: Path) -> None:
    """Even when a sign-in exists, no bearer is attached. Etsy rotates the
    refresh token on every use, so a bearer the calls do not need would only
    add a refresh -- and a chance to race `plan`/`apply` or the e2e layer for
    the one valid token -- to every market research."""
    _env(workspace_root, KEY_PAIR)
    tokens = workspace_root / layout.AUTH_DIR / layout.ETSY_TOKENS_FILE
    tokens.parent.mkdir(parents=True, exist_ok=True)
    tokens.write_text("this is not a token file", encoding="utf-8")
    seen: list[httpx.Request] = []

    client = _market_over(workspace_root, seen)
    assert client is not None
    client.review_count(1)

    assert "authorization" not in seen[0].headers
