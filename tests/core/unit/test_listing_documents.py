"""``listing.yaml``'s one reader and writer, and the listing's lock.

Every writer of a listing document takes this lock. Competing writers are
made to overlap with threads and a held lock, not left to timing.
"""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

import pytest
import yaml
from pydantic import ValidationError

from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.workspace.listing_documents import (
    Document,
    ListingDocuments,
    ListingMissingError,
    ListingNameTakenError,
)
from etsy_listings.core.workspace.workspace import InvalidNameError, Workspace

from tests.support.builders import FIXTURE_LISTING as NAME
from tests.support.refusals import refuse_reads
from tests.support.source_files import crlf, identity


@pytest.fixture
def documents(workspace: Workspace) -> ListingDocuments:
    return ListingDocuments(workspace)


def a_document(**over: Any) -> dict[str, Any]:
    document: dict[str, Any] = {
        "garment_profile": "comfort-colors-1717",
        "design": {"default": "designs/take-a-hike.png"},
        "colors": ["black"],
        "brief": "",
        "prices": {"S": "349 NOK"},
        "media": [],
    }
    document.update(over)
    return document


def _on_disk(workspace: Workspace, name: str = NAME) -> Document:
    loaded: Document = yaml.safe_load(workspace.listing_file(name).read_text(encoding="utf-8"))
    return loaded


class TestQuestions:
    def test_a_saved_listing_exists_and_its_name_is_taken(
        self, documents: ListingDocuments
    ) -> None:
        assert documents.exists(NAME)
        assert not documents.is_free(NAME)

    def test_a_leftover_directory_is_no_listing_but_its_name_is_taken(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        """A new listing there would inherit the old one's remote ids."""
        leftover = workspace.listing_dir("half-deleted")
        leftover.mkdir(parents=True)
        (leftover / "state.lock.json").write_text("{}", encoding="utf-8")

        assert not documents.exists("half-deleted")
        assert not documents.is_free("half-deleted")

    def test_an_unknown_name_is_free(self, documents: ListingDocuments) -> None:
        assert not documents.exists("never-made")
        assert documents.is_free("never-made")


class TestRead:
    def test_reads_the_document_as_written(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        assert documents.read(NAME) == _on_disk(workspace)

    def test_a_missing_listing_is_refused(self, documents: ListingDocuments) -> None:
        with pytest.raises(ListingMissingError):
            documents.read("never-made")

    def test_waits_out_a_replace_in_progress(
        self, documents: ListingDocuments, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """Windows refuses to open a file mid-replace. A read lands on the
        editor's autosave often enough that it must retry, not fail."""
        sleeps = refuse_reads(monkeypatch, times=2)

        assert documents.read(NAME)["colors"]
        assert len(sleeps) == 2


class TestEdit:
    def test_writes_what_the_change_returns(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        written = documents.edit(NAME, lambda raw: {**raw, "brief": "A sunset hike."})

        assert written is not None
        assert written["brief"] == "A sunset hike."
        assert _on_disk(workspace)["brief"] == "A sunset hike."

    def test_a_declined_change_writes_nothing(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        before = workspace.listing_file(NAME).read_bytes()

        assert documents.edit(NAME, lambda raw: None) is None
        assert workspace.listing_file(NAME).read_bytes() == before

    def test_a_raising_change_writes_nothing(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        before = workspace.listing_file(NAME).read_bytes()

        def refuse(raw: Document) -> Document:
            raise ValueError("no")

        with pytest.raises(ValueError, match="no"):
            documents.edit(NAME, refuse)
        assert workspace.listing_file(NAME).read_bytes() == before

    def test_an_edit_applies_to_a_document_broken_by_hand(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        documents.write(NAME, a_document())
        broken = workspace.listing_file(NAME)
        broken.write_text(broken.read_text(encoding="utf-8") + "colours: [teal]\n", "utf-8")

        documents.edit(NAME, lambda raw: {**raw, "brief": "A sunset hike."})

        assert _on_disk(workspace)["brief"] == "A sunset hike."
        assert _on_disk(workspace)["colours"] == ["teal"]

    def test_a_missing_listing_is_refused_and_not_recreated(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        with pytest.raises(ListingMissingError):
            documents.edit("never-made", lambda raw: raw)
        assert not workspace.listing_dir("never-made").exists()

    def test_keeps_non_ascii_text_readable(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        """A seller opens ``listing.yaml`` by hand; ``Ærø`` must not become
        an escape sequence there."""
        documents.edit(NAME, lambda raw: {**raw, "brief": "Hike on Ærø"})

        assert "Hike on Ærø" in workspace.listing_file(NAME).read_text(encoding="utf-8")

    def test_an_edit_waiting_for_the_lock_reads_what_the_holder_wrote(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        """Two read-merge-writes interleaved would lose the first. The second
        must read inside the lock, after the first has written."""
        finished = threading.Event()

        def second() -> None:
            documents.edit(
                NAME, lambda raw: {**raw, "etsy": {**raw["etsy"], "title": "Take A Hike Tee"}}
            )
            finished.set()

        with documents.lock(NAME):
            waiting = threading.Thread(target=second)
            waiting.start()
            assert not finished.wait(0.2), "the edit did not wait for the lock"
            documents.edit(NAME, lambda raw: {**raw, "brief": "A sunset hike."})
        waiting.join(timeout=5)

        written = _on_disk(workspace)
        assert written["brief"] == "A sunset hike."
        assert written["etsy"]["title"] == "Take A Hike Tee"


class TestCreate:
    def test_writes_a_new_listing_and_answers_its_path(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        path = documents.create("fresh", a_document())

        assert path == workspace.listing_file("fresh")
        assert _on_disk(workspace, "fresh") == a_document()

    def test_refuses_a_taken_name_before_looking_at_the_document(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        before = workspace.listing_file(NAME).read_bytes()

        with pytest.raises(ListingNameTakenError):
            documents.create(NAME, a_document(prices={"S": 349}))
        assert workspace.listing_file(NAME).read_bytes() == before

    def test_refuses_a_malformed_document_and_writes_nothing(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        with pytest.raises(ValidationError):
            documents.create("bad-money", a_document(prices={"S": 349}))
        assert not workspace.listing_dir("bad-money").exists()

    def test_refuses_a_name_that_is_not_a_path_segment(self, documents: ListingDocuments) -> None:
        with pytest.raises(InvalidNameError):
            documents.create("../escape", a_document())


class TestWrite:
    def test_replaces_a_document_already_there(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        documents.write(NAME, a_document(brief="Rewritten."))

        assert _on_disk(workspace)["brief"] == "Rewritten."


class TestLock:
    """Scope, case and name checks are the keyed locks' own
    (``test_workspace_locks.py``)."""

    def test_a_holder_may_take_it_again(self, documents: ListingDocuments) -> None:
        """A rename holds the lock and moves the proposal, whose store takes
        it too."""
        with documents.lock(NAME), documents.lock(NAME, "hike-away"):
            documents.edit(NAME, lambda raw: {**raw, "brief": "Nested."})

        assert documents.read(NAME)["brief"] == "Nested."


HAND_EDITED = """\
# Hiking tee -- kept apart from the batch ones.
garment_profile: comfort-colors-1717
design: { default: designs/take-a-hike.png }   # flow style
colors: [black, ivory]
brief: >
  Retro 70s sunset mountain scene.
  Text reads "TAKE A HIKE".
prices:
  S: 349 NOK   # matches the shop
  M: 349 NOK
etsy:
  title: 'Take A Hike'
  tags: []
media:
  - { id: flat-lay-01-black, template: flat-lay-01, colour: black }
"""


class TestSourcePreservation:
    """ADR-0055: an edit changes the edited value and no other byte."""

    @pytest.fixture
    def hand_edited(self, workspace: Workspace) -> Path:
        path = workspace.listing_file(NAME)
        path.write_bytes(crlf(HAND_EDITED).encode("utf-8"))
        return path

    def test_an_edit_keeps_comments_quotes_flow_style_and_crlf(
        self, documents: ListingDocuments, hand_edited: Path
    ) -> None:
        documents.edit(NAME, lambda raw: {**raw, "etsy": {**raw["etsy"], "title": "Hike Tee"}})

        expected = HAND_EDITED.replace("'Take A Hike'", "'Hike Tee'")
        assert hand_edited.read_bytes() == crlf(expected).encode("utf-8")

    def test_an_edit_that_changes_nothing_leaves_the_file_alone(
        self, documents: ListingDocuments, hand_edited: Path
    ) -> None:
        before = identity(hand_edited)

        documents.edit(NAME, lambda raw: {**raw, "colors": ["black", "ivory"]})

        assert identity(hand_edited) == before
        assert hand_edited.read_bytes() == crlf(HAND_EDITED).encode("utf-8")

    @pytest.mark.parametrize("nested", [False, True], ids=["brief", "nested-title"])
    def test_in_place_callback_changes_are_persisted(
        self, documents: ListingDocuments, hand_edited: Path, *, nested: bool
    ) -> None:
        def change(raw: Document) -> Document:
            if nested:
                raw["etsy"]["title"] = "Hike Tee"
            else:
                raw["brief"] = "A sunset hike."
            return raw

        returned = documents.edit(NAME, change)

        saved = documents.read(NAME)
        assert saved["etsy"]["title"] == ("Hike Tee" if nested else "Take A Hike")
        if not nested:
            assert saved["brief"] == "A sunset hike."
        assert saved["design"] == {"default": "designs/take-a-hike.png"}
        assert returned == saved
        assert b"# Hiking tee" in hand_edited.read_bytes()

    def test_in_place_noop_does_not_replace_or_canonicalize(
        self, documents: ListingDocuments, hand_edited: Path
    ) -> None:
        before = identity(hand_edited)

        def change(raw: Document) -> Document:
            raw["etsy"]["tags"].append("temporary")
            raw["etsy"]["tags"].clear()
            return raw

        returned = documents.edit(NAME, change)

        assert returned == documents.read(NAME)
        assert identity(hand_edited) == before
        assert hand_edited.read_bytes() == crlf(HAND_EDITED).encode("utf-8")

    def test_writing_over_an_existing_document_edits_it_in_place(
        self, documents: ListingDocuments, hand_edited: Path
    ) -> None:
        document = yaml.safe_load(HAND_EDITED)
        document["media"].append({"template": "flat-lay-01", "colour": "ivory"})

        documents.write(NAME, document)

        expected = HAND_EDITED.replace(
            "  - { id: flat-lay-01-black, template: flat-lay-01, colour: black }\n",
            "  - { id: flat-lay-01-black, template: flat-lay-01, colour: black }\n"
            "  - id: flat-lay-01-ivory\n    template: flat-lay-01\n    colour: ivory\n",
        )
        assert hand_edited.read_bytes() == crlf(expected).encode("utf-8")


_MOCKUPS: list[Any] = [
    {"template": "flat-lay-01", "colour": "black"},
    {"template": "flat-lay-01", "colour": "black"},
    "common-media/size-guide.png",
    {"ref": "./back.png", "id": "back"},
]
_BLACK = {"template": "flat-lay-01", "colour": "black"}


def _ids(document: Document) -> list[str | None]:
    return [e.get("id") if isinstance(e, dict) else None for e in document["media"]]


def _write_by_hand(workspace: Workspace, document: Document) -> None:
    workspace.listing_file(NAME).write_text(yaml.safe_dump(document), encoding="utf-8")


class TestEntryIds:
    """Every writer ends up here, so this is the one place a mockup entry gets its id
    (technical design, *Media entries*)."""

    def test_create_gives_each_mockup_an_id(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        documents.create("new-one", a_document(media=_MOCKUPS))

        assert _ids(_on_disk(workspace, "new-one")) == [
            "flat-lay-01-black",
            "flat-lay-01-black-2",
            None,
            "back",
        ]

    def test_write_gives_each_mockup_an_id(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        documents.write(NAME, a_document(media=[_BLACK, {**_BLACK, "id": "flat-lay-01-black"}]))

        assert _ids(_on_disk(workspace)) == ["flat-lay-01-black-2", "flat-lay-01-black"]

    def test_an_edit_gives_an_added_mockup_an_id_and_keeps_the_others(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        documents.write(NAME, a_document(media=[{**_BLACK, "id": "kept-by-hand"}]))

        documents.edit(NAME, lambda raw: {**raw, "media": [*raw["media"], _BLACK]})

        assert _ids(_on_disk(workspace)) == ["kept-by-hand", "flat-lay-01-black"]

    def test_an_existing_id_never_changes(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        documents.write(NAME, a_document(media=[_BLACK]))

        documents.edit(NAME, lambda raw: {**raw, "colors": ["black", "ivory"]})
        documents.edit(NAME, lambda raw: {**raw, "media": [{**raw["media"][0], "colour": "ivory"}]})

        assert _ids(_on_disk(workspace)) == ["flat-lay-01-black"]

    def test_an_edit_that_changes_nothing_still_fills_missing_ids(
        self, workspace: Workspace, documents: ListingDocuments
    ) -> None:
        """How the migration script gives a listing written before ids its ids."""
        _write_by_hand(workspace, a_document(media=[{**_BLACK, "id": "kept"}, _BLACK]))

        documents.edit(NAME, lambda raw: raw)

        assert _ids(_on_disk(workspace)) == ["kept", "flat-lay-01-black"]

    def test_a_mockup_without_an_id_fails_validation_when_read(self, workspace: Workspace) -> None:
        _write_by_hand(workspace, a_document(media=[_BLACK]))

        with pytest.raises(ConfigLoadError, match="id"):
            workspace.load_listing(NAME)
