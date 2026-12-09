"""Behaviour tests for the listings UI's FastAPI endpoints, against a writable
copy of the fixture workspace: real files on disk, no network, no fakes.
"""

from __future__ import annotations

import os
import shutil
import time
from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient, FakeEtsyShopClient
from etsy_listings.core.clients.etsy.models import ShopSection
from etsy_listings.core.clients.etsy.tokens import EtsyRefreshBusyError
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.workspace import facts
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import etsystate
from etsy_listings.server.api.app import create_app

from tests.support.builders import (
    copy_listing,
    edit_garment_profile,
    edit_listing,
    listing_file,
    set_etsy_shop_id,
)
from tests.support.clients import FakeClients

VIDEOS = Path(__file__).parents[2] / "fixtures" / "video"
LISTING = "/api/listings/take-a-hike"
COMFORT_COPY = "---\ntitle: Comfort Colors\ntargets: [description]\n---\nPrinted to order."
BUSY = "Refresh still running. Try again shortly."


@pytest.fixture
def client(workspace_root: Path, fake_clients: FakeClients) -> TestClient:
    return serve(workspace_root, fake_clients)


def serve(workspace_root: Path, clients: FakeClients | None = None) -> TestClient:
    """The app over the workspace as it is now, building its Etsy and Printify
    clients from ``clients``, or the real ones when there are none."""
    workspace = Workspace.discover(root_override=workspace_root)
    if clients is None:
        return TestClient(create_app(workspace))
    return TestClient(create_app(workspace, clients=clients.factories()))


@pytest.fixture(autouse=True)
def _no_remembered_etsy_states() -> Iterator[None]:
    """`etsystate`'s memo is process-wide on purpose (one `ui` process, one
    workspace), which makes it shared state between tests. Cleared either side
    so a listing id that meant "live" in one test does not mean it in the
    next."""
    etsystate.forget()
    yield
    etsystate.forget()


def write_lock(
    workspace_root: Path,
    name: str = "take-a-hike",
    *,
    etsy_listing_id: int | None = None,
    product_id: str | None = None,
    applied: bool = True,
    incomplete: bool = False,
) -> Path:
    """A lockfile for *name*, as an apply would have left it.

    ``applied`` separates "this listing has been through the pipeline" from
    "something wrote a lockfile carrying only ids": `stages_completed` records
    the former, and `draft` vs `deployed` turns on it. ``incomplete`` stands in
    for ADR-0037's marker, set the way a failed `apply` leaves it.
    """
    remote: dict[str, object] = {}
    if etsy_listing_id is not None:
        remote["etsy_listing_id"] = etsy_listing_id
    if product_id is not None:
        remote["printify_product_id"] = product_id
    lock = Lockfile.empty(tool_version="test", applied_at="2024-01-01T00:00:00").model_copy(
        update={"remote": remote, "stages_completed": ["render"] if applied else []}
    )
    if incomplete:
        lock = lock.marked_incomplete("etsy_listing")
    path = workspace_root / "listings" / name / "state.lock.json"
    lock.write(path)
    # `edited_since_apply` compares the two mtimes, and two files written in
    # the same tick are not reliably ordered: age the listing rather than
    # post-date the lockfile, leaving "now" free for a later PATCH.
    touch(workspace_root / "listings" / name / "listing.yaml", offset=-10)
    return path


class CountingEtsyListingClient(FakeEtsyListingClient):
    """The fake, plus how many batch reads it was asked for: opening the
    table costs one round trip, and only a counter can hold that."""

    def __init__(self, states: dict[int, str]) -> None:
        super().__init__()
        for listing_id, state in states.items():
            self.seed_listing(listing_id, state=state)
        self.batch_calls = 0

    def listing_states(self, listing_ids: Sequence[int]) -> dict[int, str]:
        self.batch_calls += 1
        return super().listing_states(listing_ids)


EtsyStates = Callable[[dict[int, str]], CountingEtsyListingClient]


@pytest.fixture
def etsy_says(fake_clients: FakeClients) -> EtsyStates:
    """Point the status endpoints at an in-memory Etsy reporting these states,
    through the app's client factories."""

    def install(states: dict[int, str]) -> CountingEtsyListingClient:
        fake = CountingEtsyListingClient(states)
        fake_clients.etsy_listing = fake
        return fake

    return install


def touch(path: Path, *, offset: float) -> None:
    """Move *path*'s mtime ``offset`` seconds into the future (or past)."""
    stamp = time.time() + offset
    os.utime(path, (stamp, stamp))


def by_name(rows: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    return {row["name"]: row for row in rows}


def row(client: TestClient, name: str = "take-a-hike") -> dict[str, Any]:
    return by_name(client.get("/api/listings").json())[name]


def detail(client: TestClient) -> dict[str, Any]:
    body: dict[str, Any] = client.get(LISTING).json()
    return body


def issues(client: TestClient) -> list[dict[str, str]]:
    found: list[dict[str, str]] = detail(client)["issues"]
    return found


def write_common_copy(workspace_root: Path, name: str, text: str = COMFORT_COPY) -> Path:
    shared = workspace_root / "common-copy"
    shared.mkdir(exist_ok=True)
    path = shared / name
    path.write_text(text, encoding="utf-8")
    return path


def set_description(client: TestClient, ref: str) -> None:
    client.patch(LISTING, json={"etsy": {"description": {"lead": "A retro sunset.", "ref": ref}}})


def add_clip(workspace_root: Path, video: str) -> None:
    shutil.copy(VIDEOS / video, workspace_root / "listings" / "take-a-hike" / "clip.mp4")
    edit_listing(
        workspace_root, media=[{"template": "flat-lay-01", "colour": "black"}, "./clip.mp4"]
    )


def written_listing(workspace_root: Path) -> dict[str, Any]:
    document: dict[str, Any] = yaml.safe_load(
        listing_file(workspace_root).read_text(encoding="utf-8")
    )
    return document


class TestListListings:
    def test_includes_the_fixture_listing(self, client: TestClient) -> None:
        listed = row(client)
        assert listed["garment_profile"] == "comfort-colors-1717"
        assert listed["colour_count"] == 4
        assert listed["status"] == "draft"
        assert listed["section"] is None
        # A draft row has no remote ids.
        assert (listed["etsy_listing_id"], listed["printify_product_id"]) == (None, None)
        # The fixture design (360x432) is far short of the garment's print
        # area and the copy is still blank: both are real business blockers.
        assert listed["issue_counts"]["block"] >= 2

    def test_says_where_the_time_went_in_a_server_timing_header(self, client: TestClient) -> None:
        """A slow table is diagnosed from the browser's network panel, so the
        answer names every phase it timed, each in milliseconds."""
        header = client.get("/api/listings").headers["Server-Timing"]
        phases = dict(entry.split(";dur=") for entry in header.split(", "))
        assert set(phases) == {
            "catalogue",
            "ids",
            "etsy",
            "load",
            "status",
            "inputs",
            "checks",
            "total",
        }
        assert all(float(ms) >= 0 for ms in phases.values())

    def test_a_row_names_the_design_its_thumbnail_is_addressed_by(self, client: TestClient) -> None:
        """A row carries the name `GET /api/listing-designs/{name}/thumbnail`
        takes: the stem, not the ``designs/take-a-hike.png`` ref."""
        design = row(client)["design"]
        assert design == "take-a-hike"
        assert client.get(f"/api/listing-designs/{design}/thumbnail").status_code == 200

    @pytest.mark.parametrize(
        ("design", "thumbnail"),
        [
            ({"default": "designs/one.png"}, "one"),
            ({"on-light": "designs/light.png", "on-dark": "designs/dark.png"}, "light"),
            ({"on-light": "designs/light.png", "on-dark": None}, "light"),
            ({"on-light": None, "on-dark": "designs/dark.png"}, "dark"),
            ({"on-light": None, "on-dark": None}, None),
            # A colour's own design is never promoted to stand for the listing.
            ({"on-light": None, "on-dark": None, "moss": "designs/moss.png"}, None),
            ({}, None),
        ],
    )
    def test_a_row_shows_the_representative_artwork(
        self,
        client: TestClient,
        workspace_root: Path,
        design: dict[str, str | None],
        thumbnail: str | None,
    ) -> None:
        """Spec, *Representative artwork*: the first non-null of ``default``,
        ``on-light``, ``on-dark``; with none, no picture."""
        edit_listing(workspace_root, design=design)
        assert row(client)["design"] == thumbnail

    def test_an_applied_row_carries_the_ids_its_open_menu_links_to(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        """ "Open on Etsy / Open on Printify" costs no extra request per row."""
        write_lock(workspace_root, etsy_listing_id=555, product_id="abc123")
        listed = row(client)
        assert (listed["etsy_listing_id"], listed["printify_product_id"]) == (555, "abc123")

    def test_a_row_names_its_shop_section(self, client: TestClient, workspace_root: Path) -> None:
        edit_listing(
            workspace_root, etsy={**written_listing(workspace_root)["etsy"], "section": "Outdoors"}
        )
        assert row(client)["section"] == "Outdoors"


class TestGetListingDetail:
    @pytest.mark.parametrize("method", ["get", "patch"])
    def test_404s_for_an_unknown_listing(self, client: TestClient, method: str) -> None:
        assert client.request(method, "/api/listings/does-not-exist", json={}).status_code == 404

    def test_returns_the_full_listing_document(self, client: TestClient) -> None:
        body = detail(client)
        assert body["name"] == "take-a-hike"
        assert body["garment_profile"] == "comfort-colors-1717"
        assert body["colors"] == ["black", "blue-jean", "ivory", "moss"]
        assert body["status"] == "draft"
        assert body["field_errors"] == {}

    @pytest.mark.parametrize(
        "design",
        [
            None,
            # A missing secondary design does not mask a primary change.
            {"default": "designs/take-a-hike.png", "moss": "designs/missing.png"},
        ],
    )
    def test_design_content_change_updates_editor_identity(
        self, client: TestClient, workspace_root: Path, design: dict[str, str] | None
    ) -> None:
        if design is not None:
            edit_listing(workspace_root, design=design)
        first = detail(client)["design_content_hash"]
        design_file = workspace_root / "designs" / "take-a-hike.png"
        design_file.write_bytes(design_file.read_bytes() + b"updated")

        assert first is not None
        assert detail(client)["design_content_hash"] != first

    def test_profile_blueprint_context_changes_without_a_new_profile_name(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        original = detail(client)
        edit_garment_profile(
            workspace_root,
            "comfort-colors-1717",
            blueprint={"brand": "New Brand", "model": "2000", "title": "Long sleeve tee"},
        )

        updated = detail(client)

        assert updated["garment_profile"] == original["garment_profile"]
        assert updated["garment_materials"] == original["garment_materials"]
        assert updated["garment_product_type"] == "Long sleeve tee"
        assert updated["garment_brand"] == "New Brand"
        assert updated["garment_model"] == "2000"

    def test_returns_listing_yaml_modified_time(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        path = listing_file(workspace_root)
        touch(path, offset=-3600)

        expected = datetime.fromtimestamp(path.stat().st_mtime, tz=UTC)
        assert datetime.fromisoformat(detail(client)["modified_at"]) == expected

    def test_reports_the_blank_title_as_a_details_block(self, client: TestClient) -> None:
        assert any(
            i["tab"] == "details" and i["severity"] == "block" and "title" in i["message"].lower()
            for i in issues(client)
        )

    def test_a_bad_common_copy_ref_is_a_details_block_and_composes_the_lead_alone(
        self, client: TestClient
    ) -> None:
        """The composed preview must not also raise: it just cannot include a
        body it could not load."""
        set_description(client, "common-copy/x.md")

        body = detail(client)

        assert any(
            i["tab"] == "details"
            and i["severity"] == "block"
            and "common-copy/x.md" in i["message"]
            for i in body["issues"]
        )
        assert body["description_composed"] == "A retro sunset."

    def test_composes_the_description_from_lead_and_ref_body(
        self, client: TestClient, workspace_root: Path, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """`description_composed` is the string every deployment reader gets
        from `Workspace.compose_description`, so the editor previews the final
        copy from it. The issue check and the preview share one read of the
        common-copy file, so a valid ref raises no description issue even when
        the file goes away after that read."""
        copy_file = write_common_copy(workspace_root, "comfort-colors.md")
        set_description(client, "common-copy/comfort-colors.md")
        original = Workspace.load_common_copy
        reads = 0

        def read_then_remove(workspace: Workspace, ref: str):
            nonlocal reads
            reads += 1
            document = original(workspace, ref)
            copy_file.unlink()
            return document

        monkeypatch.setattr(Workspace, "load_common_copy", read_then_remove)
        body = detail(client)

        assert reads == 1
        assert body["description_composed"] == "A retro sunset.\n\nPrinted to order."
        assert not any("common-copy" in issue["message"] for issue in body["issues"])

    def test_reports_the_undersized_design_as_a_variants_block(self, client: TestClient) -> None:
        matches = [i for i in issues(client) if i["tab"] == "variants" and i["severity"] == "block"]
        assert any("360" in i["message"] for i in matches)

    def test_reports_a_too_short_video_as_an_images_block_naming_it(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        """ADR-0045's gate, read through `WorkspaceFacts` off the real file."""
        add_clip(workspace_root, "short-2s-512.mp4")

        [block] = [i for i in issues(client) if "./clip.mp4" in i["message"]]
        assert (block["severity"], block["tab"]) == ("block", "images")
        assert "3–15 seconds" in block["message"]

    def test_a_video_s_audio_is_a_note_the_table_does_not_count(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        before = row(client)["issue_counts"]
        add_clip(workspace_root, "with-audio-3s-512.mp4")

        assert [i["severity"] for i in issues(client) if "./clip.mp4" in i["message"]] == ["info"]
        assert row(client)["issue_counts"] == before

    def test_blocks_on_colours_the_garment_profile_does_not_classify(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        """Tone classification is mandatory shared garment data (ADR-0053): a colour
        the profile leaves out blocks deploying and names the file to fix."""
        assert not [i for i in issues(client) if i["where"].startswith(("Artwork", "Fix it in"))]
        edit_garment_profile(workspace_root, "comfort-colors-1717", colors={"black": "dark"})

        assert {
            "severity": "block",
            "tab": "variants",
            "where": "Fix it in garment-profiles/comfort-colors-1717.yaml",
            "message": "Blue-jean, Ivory and Moss aren't marked light or dark in the "
            "comfort-colors-1717 garment profile",
        } in issues(client)

    def test_an_applied_listing_carries_its_remote_ids(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        write_lock(workspace_root, etsy_listing_id=555, product_id="abc123")

        body = detail(client)
        assert body["status"] == "deployed"
        assert (body["etsy_listing_id"], body["printify_product_id"]) == (555, "abc123")


@dataclass(frozen=True)
class Setup:
    lock: dict[str, bool] | None = field(default_factory=dict)
    etsy: str | None = None
    edited: bool = False


class TestListingStatus:
    """The four-state lifecycle (`engine/status.py`) end to end, where the two
    local facts (applied, edited since) meet the remote one (published).
    Without a faked Etsy client, "live" is never guessed at."""

    @pytest.mark.parametrize(
        ("setup", "status"),
        [
            pytest.param(Setup(lock=None), "draft", id="never-applied"),
            pytest.param(Setup(), "deployed", id="applied"),
            # Ids but no completed stage is no evidence of an apply.
            pytest.param(Setup(lock={"applied": False}), "draft", id="no-stage-completed"),
            pytest.param(Setup(edited=True), "draft", id="edited-deployed"),
            pytest.param(Setup(etsy="active"), "live", id="published"),
            # The same edit that sends `deployed` back to `draft` sends a live
            # listing to `dirty`: a buyer is looking at the stale copy.
            pytest.param(Setup(etsy="active", edited=True), "dirty", id="edited-live"),
            # ADR-0037: nothing about mtimes says a failed apply's Etsy copy
            # might not match what was reviewed; only the marker does.
            pytest.param(
                Setup(lock={"incomplete": True}, etsy="active"), "dirty", id="partial-apply"
            ),
            # The pipeline never activates a listing: it waits as a draft.
            pytest.param(Setup(etsy="draft"), "deployed", id="etsy-draft"),
            # `sold_out` is a published listing in a particular condition.
            pytest.param(Setup(etsy="sold_out"), "live", id="sold-out"),
        ],
    )
    def test_status(
        self,
        client: TestClient,
        workspace_root: Path,
        etsy_says: EtsyStates,
        setup: Setup,
        status: str,
    ) -> None:
        if setup.lock is not None:
            write_lock(
                workspace_root,
                etsy_listing_id=555,
                applied=setup.lock.get("applied", True),
                incomplete=setup.lock.get("incomplete", False),
            )
        if setup.etsy is not None:
            etsy_says({555: setup.etsy})
        if setup.edited:
            client.patch(LISTING, json={"brief": "a new brief"})
        assert detail(client)["status"] == status

    def test_the_table_asks_etsy_once_for_every_row(
        self, client: TestClient, workspace_root: Path, etsy_says: EtsyStates
    ) -> None:
        """One batch read for the whole table, not one `getListing` per row."""
        write_lock(workspace_root, etsy_listing_id=555)
        fake = etsy_says({555: "active"})

        assert row(client)["status"] == "live"
        assert fake.batch_calls == 1

    def test_the_table_reads_the_template_catalogue_once_for_every_row(
        self, client: TestClient, workspace_root: Path, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """Every row's issue check needs each template's kind and colours;
        `WorkspaceFacts` gathers them once per request, so no template is
        parsed twice however many rows the table has."""
        copy_listing(workspace_root, "second-listing")
        parsed: list[str] = []
        real = facts.template_state

        def counting(workspace: Workspace, template: str) -> object:
            parsed.append(template)
            return real(workspace, template)

        monkeypatch.setattr(facts, "template_state", counting)

        rows = client.get("/api/listings").json()

        assert {r["name"] for r in rows} == {"take-a-hike", "second-listing"}
        assert parsed, "the check really does read the catalogue"
        assert sorted(parsed) == sorted(set(parsed)), f"a template parsed twice: {parsed}"

    def test_a_workspace_with_no_etsy_credentials_still_lists(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        """No key pair is an ordinary state: the page opens, nothing is live."""
        write_lock(workspace_root, etsy_listing_id=555)
        assert row(client)["status"] == "deployed"


class TestPatchListing:
    def test_updating_the_title_clears_its_own_issue(self, client: TestClient) -> None:
        response = client.patch(LISTING, json={"etsy": {"title": "Take A Hike Tee"}})
        assert response.status_code == 200
        body = response.json()
        assert body["etsy"]["title"] == "Take A Hike Tee"
        assert not any(
            i["tab"] == "details" and "title" in i["message"].lower() for i in body["issues"]
        )
        # A listing does not own materials, but tells the editor what the
        # selected garment will send to Etsy.
        assert body["garment_materials"] == ["cotton"]

    def test_an_invalid_price_is_rejected_with_a_field_error_and_writes_nothing(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        before = listing_file(workspace_root).read_text(encoding="utf-8")

        response = client.patch(LISTING, json={"prices": {"S": "not-a-price"}})
        assert response.status_code == 200
        assert response.json()["field_errors"], "an unparseable price must be reported"
        assert listing_file(workspace_root).read_text(encoding="utf-8") == before

    def test_a_colour_out_of_range_for_its_kind_is_a_business_block(
        self, client: TestClient
    ) -> None:
        """`colour-chart-01` is a `multiple`-kind template: naming a colour on
        it lands in `issues`, not `field_errors`."""
        response = client.patch(
            LISTING, json={"media": [{"template": "colour-chart-01", "colour": "black"}]}
        )
        assert response.status_code == 200
        body = response.json()
        assert body["field_errors"] == {}
        assert any(i["tab"] == "images" and i["severity"] == "block" for i in body["issues"])


def a_document(**over: object) -> dict[str, object]:
    document: dict[str, object] = {
        "garment_profile": "comfort-colors-1717",
        "design": {"default": "designs/take-a-hike.png"},
        "colors": ["black"],
        "brief": "",
        "prices": {"S": "349 NOK"},
        "media": [],
    }
    document.update(over)
    return document


class TestCreateListing:
    """Naming a listing creates it with the document sent. As with PATCH, a
    document that will not validate is a 200 carrying `field_errors` with
    nothing written; only a *name* gets a status code."""

    def create(self, client: TestClient, name: str, **over: object) -> Any:
        return client.post("/api/listings", json={"name": name, "document": a_document(**over)})

    def test_writes_the_document_it_was_given_and_returns_it(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        # The fixture has no `pricing-plans/`, which a first listing must not need.
        assert not (workspace_root / "pricing-plans").exists()
        response = self.create(client, "my-new-shirt")
        assert response.status_code == 200
        body = response.json()
        assert body["name"] == "my-new-shirt"
        assert body["design"] == {"default": "designs/take-a-hike.png"}
        assert body["colors"] == ["black"]
        assert written_listing_named(workspace_root, "my-new-shirt")["colors"] == ["black"]

    def test_an_incomplete_document_is_written_and_its_gaps_reported(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        """ADR-0043: naming writes it. No price source is an incompleteness, not
        a malformed document, so the file appears with the block issue."""
        response = self.create(client, "half-done", prices={}, pricing_plan=None)
        assert response.status_code == 200
        body = response.json()
        assert body["name"] == "half-done"
        assert any(i["where"] == "Pricing" and i["severity"] == "block" for i in body["issues"])
        assert (workspace_root / "listings" / "half-done" / "listing.yaml").is_file()

    def test_a_structurally_broken_document_comes_back_as_field_errors(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        """A bare number is not a price: malformed is not written."""
        response = self.create(client, "bad-money", prices={"S": 349})
        assert response.status_code == 200
        assert response.json()["field_errors"] != {}
        assert not (workspace_root / "listings" / "bad-money").exists()

    @pytest.mark.parametrize(
        ("name", "status"),
        [
            ("take-a-hike", 409),
            # A directory left with a lockfile and no document would hand the
            # new listing the old one's remote ids.
            ("half-deleted", 409),
            ("../escape", 400),
        ],
    )
    def test_refuses_a_name(
        self, client: TestClient, workspace_root: Path, name: str, status: int
    ) -> None:
        leftover = workspace_root / "listings" / "half-deleted"
        leftover.mkdir(parents=True)
        (leftover / "state.lock.json").write_text("{}", encoding="utf-8")
        assert self.create(client, name).status_code == status


def written_listing_named(workspace_root: Path, name: str) -> dict[str, Any]:
    document: dict[str, Any] = yaml.safe_load(
        (workspace_root / "listings" / name / "listing.yaml").read_text(encoding="utf-8")
    )
    return document


class TestListingDraft:
    def test_the_draft_has_nothing_chosen(self, client: TestClient) -> None:
        # It opens in a workspace with no pricing plan, which has never made one.
        response = client.get("/api/listing-draft")
        assert response.status_code == 200
        body = response.json()
        assert body["name"] == ""
        assert body["status"] == "draft"
        assert body["garment_profile"] == ""
        assert body["design"] == {}
        assert body["colors"] == []
        assert body["pricing_plan"] is None
        assert body["media"] == []
        assert body["etsy"]["title"] == ""
        assert body["etsy"]["description"] == {"lead": "", "text": None, "ref": None}
        assert body["gestures"] == []
        blocks = {i["where"] for i in body["issues"] if i["severity"] == "block"}
        assert {
            "Variants › Garment profile",
            "Artwork",
            "Variants › Colours",
            "Pricing",
            "Listing Images",
        } <= blocks

    def test_describing_a_candidate_recomputes_its_issues(self, client: TestClient) -> None:
        """Pick colours and the "no colours" block goes away: the banner is the
        only channel an unsaved listing has for being told what it needs."""
        document = a_document()
        del document["prices"]
        body = client.post("/api/listing-draft", json={"document": document}).json()
        wheres = {i["where"] for i in body["issues"] if i["severity"] == "block"}
        assert "Variants › Colours" not in wheres
        assert "Variants › Garment profile" not in wheres
        assert "Pricing" in wheres

    def test_a_structurally_broken_candidate_comes_back_as_field_errors(
        self, client: TestClient
    ) -> None:
        """The rest of the body describes the empty draft, which is why the
        editor keeps its own state for everything but `field_errors`."""
        document = a_document(prices={"S": 349})
        body = client.post("/api/listing-draft", json={"document": document}).json()
        assert body["field_errors"] != {}

    def test_an_unusable_garment_profile_is_an_issue_not_a_400(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        """`""` reaches `_segment`, which refuses it; that fills in one line of
        the banner rather than taking the editor down."""
        edit_listing(workspace_root, garment_profile="")

        response = client.get(LISTING)
        assert response.status_code == 200
        assert any(
            i["where"] == "Variants › Garment profile" and i["severity"] == "block"
            for i in response.json()["issues"]
        )


class TestRenameListing:
    def rename(self, client: TestClient, new_name: str, name: str = "take-a-hike") -> Any:
        return client.post(f"/api/listings/{name}/rename", json={"new_name": new_name})

    def test_moves_the_directory_and_its_lockfile(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        write_lock(workspace_root, etsy_listing_id=12345, product_id="prod-1")

        response = self.rename(client, "hike-away")
        assert response.status_code == 200
        assert response.json()["name"] == "hike-away"
        # The ids came from the lockfile, so reading them back proves it moved.
        assert response.json()["etsy_listing_id"] == 12345

        moved = workspace_root / "listings" / "hike-away"
        assert not (workspace_root / "listings" / "take-a-hike").exists()
        assert (moved / "listing.yaml").is_file()
        assert (moved / "state.lock.json").is_file()

    def test_renaming_to_the_same_name_changes_nothing(self, client: TestClient) -> None:
        """Blur commits an unchanged name constantly; that is not a conflict."""
        response = self.rename(client, "take-a-hike")
        assert response.status_code == 200
        assert response.json()["name"] == "take-a-hike"

    @pytest.mark.parametrize(
        ("name", "new_name", "status"),
        [
            ("take-a-hike", "taken", 409),
            ("take-a-hike", "../elsewhere", 400),
            ("no-such", "whatever", 404),
        ],
    )
    def test_refuses(
        self, client: TestClient, workspace_root: Path, name: str, new_name: str, status: int
    ) -> None:
        (workspace_root / "listings" / "taken").mkdir(parents=True)
        assert self.rename(client, new_name, name).status_code == status
        assert (workspace_root / "listings" / "take-a-hike").is_dir()


class TestSupportingEndpoints:
    def test_lists_garment_profiles(self, client: TestClient, workspace_root: Path) -> None:
        profile = by_name(client.get("/api/garment-profiles").json())["comfort-colors-1717"]
        assert profile["sizes"] == ["S", "M", "L", "XL", "XXL", "XXXL"]
        # The Variants tab's colour preview is this template, not the first
        # colour-matrix in media:.
        assert profile["preview_template"] == "flat-lay-01"
        # A profile without one reports null rather than a guess from media:.
        edit_garment_profile(workspace_root, "comfort-colors-1717", preview_template=None)
        profiles = by_name(client.get("/api/garment-profiles").json())
        assert profiles["comfort-colors-1717"]["preview_template"] is None

    def test_lists_pricing_plans_marking_the_compatible_one(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        plans = workspace_root / "pricing-plans"
        plans.mkdir()
        for name, garment in [("tee-basic", "comfort-colors-1717"), ("other-garment", "other")]:
            plan = {"garment_profile": garment, "prices": {"S": "349 NOK"}, "price_overrides": {}}
            (plans / f"{name}.yaml").write_text(yaml.safe_dump(plan), encoding="utf-8")

        response = client.get(
            "/api/pricing-plans", params={"garment_profile": "comfort-colors-1717"}
        )
        listed = by_name(response.json())
        assert listed["tee-basic"]["compatible"] is True
        assert listed["other-garment"]["compatible"] is False
        # `ref` is what a PATCH writes straight into `pricing_plan:`.
        assert listed["tee-basic"]["ref"] == "pricing-plans/tee-basic.yaml"

    def test_serves_a_design_thumbnail(self, client: TestClient) -> None:
        """Downscaled: a table of full-size PNGs would cost as much as the page."""
        listed = by_name(client.get("/api/listing-designs").json())
        assert listed["take-a-hike"]["file"] == "designs/take-a-hike.png"
        response = client.get("/api/listing-designs/take-a-hike/thumbnail")
        assert response.status_code == 200
        assert response.headers["content-type"] == "image/png"
        with Image.open(BytesIO(response.content)) as img:
            assert max(img.size) <= 160
            # RGBA, not RGB: flattening would bake a transparent background
            # to opaque black instead of letting the tile's CSS show through.
            assert img.mode == "RGBA"
        assert client.get("/api/listing-designs/no-such-art/thumbnail").status_code == 404

    def test_uploads_a_listing_design_and_lists_it(self, client: TestClient) -> None:
        """The answer is the ref to write into ``design:``, and the new file is
        in the list the strip offers next. A file that is not a PNG is a 422."""
        buffer = BytesIO()
        Image.new("RGBA", (32, 32), (10, 120, 200, 255)).save(buffer, format="PNG")
        response = client.post(
            "/api/listing-designs",
            files={"file": ("sunset-ridge.png", buffer.getvalue(), "image/png")},
        )
        assert response.json() == {"name": "sunset-ridge", "file": "designs/sunset-ridge.png"}
        assert "sunset-ridge" in by_name(client.get("/api/listing-designs").json())
        refused = client.post(
            "/api/listing-designs", files={"file": ("notes.png", b"not a png", "image/png")}
        )
        assert refused.status_code == 422
        assert "not a readable image" in refused.json()["detail"]

    def test_lists_common_copy_files_with_their_front_matter(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        """The selector shows titles and summaries, not bare filenames. A file
        whose front matter will not parse is left out: picking it would fail."""
        assert client.get("/api/common-copy").json() == []
        write_common_copy(
            workspace_root,
            "comfort-colors.md",
            "---\ntitle: Comfort Colors care and fit\ntargets: [description]\n"
            "summary: Care and fit notes.\n---\nPrinted to order.",
        )
        write_common_copy(workspace_root, "broken.md", "not front matter at all")

        assert client.get("/api/common-copy").json() == [
            {
                "ref": "common-copy/comfort-colors.md",
                "title": "Comfort Colors care and fit",
                "summary": "Care and fit notes.",
            }
        ]

    def test_names_the_shop_and_tells_same_named_workspaces_apart(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        """One workspace per shop, so the sidebar says which."""
        other_root = workspace_root.parent / "other-workspace"
        other_root.mkdir()
        shutil.copyfile(workspace_root / "shop.yaml", other_root / "shop.yaml")
        with serve(other_root) as other:
            other_summary = other.get("/api/workspace").json()

        summary = client.get("/api/workspace").json()
        assert summary["shop_name"] == other_summary["shop_name"] == "TakeAHikeTees"
        assert summary["storage_id"] != other_summary["storage_id"]

    def test_reports_a_shop_with_no_name_yet_rather_than_failing(
        self, workspace_root: Path
    ) -> None:
        """`etsy.shop_name` arrives from Etsy during `setup`. Its own client:
        ``shop.yaml`` is read once, at ``Workspace.discover``."""
        path = workspace_root / "shop.yaml"
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
        del raw["etsy"]["shop_name"]
        path.write_text(yaml.safe_dump(raw, sort_keys=False), encoding="utf-8")

        response = serve(workspace_root).get("/api/workspace")
        assert response.status_code == 200
        assert response.json()["shop_name"] is None


class BusyShop(FakeEtsyShopClient):
    def shop_sections(self, shop_id: int) -> list[ShopSection]:
        raise EtsyRefreshBusyError(BUSY)


class BusyListing(FakeEtsyListingClient):
    def create_shop_section(self, shop_id: int, title: str) -> ShopSection:
        raise EtsyRefreshBusyError(BUSY)


class TestEtsySections:
    """Reading uses unscoped `EtsyShopClient.shop_sections`; creation uses the
    signed-in listing client because Etsy requires `shops_w`."""

    @pytest.mark.parametrize(
        ("shop_id", "clients"),
        [
            pytest.param(None, FakeClients, id="no-shop-id"),
            # The real clients: a workspace with no key pair.
            pytest.param(12345678, None, id="no-app-key-pair"),
            pytest.param(12345678, lambda: FakeClients(etsy_shop=BusyShop()), id="refresh-busy"),
        ],
    )
    def test_is_unavailable(
        self,
        workspace_root: Path,
        shop_id: int | None,
        clients: Callable[[], FakeClients] | None,
    ) -> None:
        if shop_id is not None:
            set_etsy_shop_id(workspace_root, shop_id)
        app = serve(workspace_root, None if clients is None else clients())
        response = app.get("/api/etsy/sections")
        assert response.status_code == 200
        assert response.json() == {"available": False, "sections": []}

    @pytest.mark.parametrize(
        "sections",
        [
            # An available empty list lets a configured shop create its first.
            [],
            [
                ShopSection(shop_section_id=1, title="Tees"),
                ShopSection(shop_section_id=2, title="Hoodies"),
            ],
        ],
    )
    def test_lists_the_live_shops_sections(
        self, workspace_root: Path, sections: list[ShopSection]
    ) -> None:
        set_etsy_shop_id(workspace_root, 12345678)
        etsy = FakeEtsyShopClient(sections=sections)
        response = serve(workspace_root, FakeClients(etsy_shop=etsy)).get("/api/etsy/sections")
        assert response.json() == {
            "available": True,
            "sections": [{"id": s.shop_section_id, "title": s.title} for s in sections],
        }

    def test_creates_a_section_through_the_signed_in_client(self, workspace_root: Path) -> None:
        set_etsy_shop_id(workspace_root, 12345678)
        etsy = FakeEtsyListingClient(sections=[ShopSection(shop_section_id=1, title="Tees")])
        sectioned = serve(workspace_root, FakeClients(etsy_listing=etsy))

        response = sectioned.post("/api/etsy/sections", json={"title": "Trail Gear"})

        assert response.status_code == 200
        assert response.json() == {"id": 2, "title": "Trail Gear"}
        assert [(s.shop_section_id, s.title) for s in etsy.created_sections] == [(2, "Trail Gear")]

    def test_refresh_busy_creation_is_retryable_without_sign_in(self, workspace_root: Path) -> None:
        etsy = BusyListing()
        set_etsy_shop_id(workspace_root, 12345678)
        sectioned = serve(workspace_root, FakeClients(etsy_listing=etsy))
        response = sectioned.post("/api/etsy/sections", json={"title": "Trail Gear"})
        assert response.status_code == 503
        assert response.json() == {"detail": BUSY}
        assert etsy.created_sections == []


class TestLifecycle:
    @pytest.mark.parametrize(
        ("etsy", "expected"),
        [
            (None, (["delete"], "draft")),
            ("active", (["retire"], "live")),
            # Etsy paused us.
            ("inactive", (["retire", "renew"], "inactive")),
            ("expired", (["retire", "renew"], "expired")),
        ],
    )
    def test_a_row_offers_the_gestures_its_state_allows(
        self,
        client: TestClient,
        workspace_root: Path,
        etsy_says: EtsyStates,
        etsy: str | None,
        expected: tuple[list[str], str],
    ) -> None:
        """The editor's action row offers what the table's row does, from the
        same rule: the detail and the summary never disagree."""
        if etsy is not None:
            write_lock(workspace_root, etsy_listing_id=555)
            etsy_says({555: etsy})
        listed = row(client)
        assert (listed["gestures"], listed["status"]) == expected
        assert detail(client)["gestures"] == expected[0]

    def test_patch_writes_retired_and_un_retire_deletes_the_key(
        self, client: TestClient, workspace_root: Path, etsy_says: EtsyStates
    ) -> None:
        write_lock(workspace_root, etsy_listing_id=555)
        etsy_says({555: "active"})
        retired = client.patch(LISTING, json={"lifecycle": "retired"})
        assert retired.json()["gestures"] == ["un-retire"]
        assert (row(client)["gestures"], row(client)["status"]) == (["un-retire"], "pending-retire")
        assert detail(client)["gestures"] == ["un-retire"]
        client.patch(LISTING, json={"lifecycle": None})
        assert "lifecycle" not in written_listing(workspace_root)
        assert row(client)["gestures"] == ["retire"]

    def test_delete_without_remotes_wipes_now(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        assert client.delete(LISTING).status_code == 204
        assert not (workspace_root / "listings" / "take-a-hike").exists()

    def test_delete_with_remotes_marks_pending_delete(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        write_lock(workspace_root, product_id="abc123")
        response = client.delete(LISTING)
        assert response.status_code == 200
        assert response.json()["status"] == "pending-delete"
        assert response.json()["gestures"] == ["cancel"]
        assert written_listing(workspace_root)["lifecycle"] == "deleted"
        # The editor offers cancel too.
        assert detail(client)["gestures"] == ["cancel"]

    def test_delete_of_a_published_listing_is_refused(
        self, client: TestClient, workspace_root: Path, etsy_says: EtsyStates
    ) -> None:
        write_lock(workspace_root, etsy_listing_id=555)
        etsy_says({555: "active"})
        response = client.delete(LISTING)
        assert response.status_code == 409
        assert "published" in response.json()["detail"]

    def test_a_lockfile_only_row_still_appears(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        write_lock(workspace_root, etsy_listing_id=555)
        listing_file(workspace_root).unlink()
        listed = row(client)
        assert listed["issue_counts"]["block"] == 1
        assert listed["gestures"] == []
