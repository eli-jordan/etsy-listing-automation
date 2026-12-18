"""``LayerFiles``: layer files read, saved with versions, one or several at once, and searched for
the components and pictures they use (technical design, *Layer files*)."""

from __future__ import annotations

import shutil
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.config.layers import LayerFile
from etsy_listings.core.layers import files as files_module
from etsy_listings.core.layers.components import (
    UnreadableUserError,
    UsagesChangedError,
    delete_component,
    list_components,
    usages,
)
from etsy_listings.core.layers.files import (
    EntryMissingError,
    GalleryImage,
    LayerFiles,
    LayerSave,
    UnreadableLayersError,
)
from etsy_listings.core.layers.versioned import StaleVersionError
from etsy_listings.core.workspace.listing_documents import ListingDocuments
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing

OTHER = "second-listing"
BLACK = GalleryImage(LISTING, "flat-lay-01-black")
IVORY = GalleryImage(LISTING, "flat-lay-01-ivory")
ELSEWHERE = GalleryImage(OTHER, "flat-lay-01-black")
BADGE = LayerFile.model_validate(
    {"layers": [{"id": "inst_1", "type": "component", "component": "badge", "x": 1, "y": 1}]}
)


def text(value: str) -> LayerFile:
    return LayerFile.model_validate({"layers": [{"id": "a", "type": "text", "text": value}]})


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    listings = workspace_root / "listings"
    shutil.copytree(listings / LISTING, listings / OTHER)
    components = workspace_root / "graphic-components"
    components.mkdir()
    (components / "badge.yaml").write_bytes(b"name: Badge\nsize: [400, 400]\nelements: []\n")
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def files(workspace: Workspace) -> LayerFiles:
    return LayerFiles(workspace)


def path_of(workspace: Workspace, image: GalleryImage) -> Path:
    return workspace.layer_file(image.listing, image.entry)


def ref_of(workspace: Workspace, image: GalleryImage) -> Any:
    media = ListingDocuments(workspace).read(image.listing)["media"]
    return next(entry for entry in media if entry["id"] == image.entry).get("layers")


def set_ref(workspace: Workspace, image: GalleryImage, ref: str | None) -> None:
    """By hand, past ``ListingDocuments``, so the file stays."""
    media = ListingDocuments(workspace).read(image.listing)["media"]
    for entry in media:
        if entry["id"] == image.entry:
            entry.pop("layers", None)
            entry.update({} if ref is None else {"layers": ref})
    edit_listing(workspace.root, image.listing, media=media)


def put(files: LayerFiles, image: GalleryImage, layers: LayerFile) -> str:
    [saved] = files.save([LayerSave(image, layers, files.read(image).version)])
    return saved.version


class TestSave:
    def test_the_key_comes_and_goes_with_the_file(
        self, workspace: Workspace, files: LayerFiles
    ) -> None:
        assert files.read(BLACK).version == "absent"

        [saved] = files.save([LayerSave(BLACK, text("Hi"), "absent")])

        data = path_of(workspace, BLACK).read_bytes()
        assert data == b"layers:\n- id: a\n  type: text\n  text: Hi\n"
        assert ref_of(workspace, BLACK) == "./layers/flat-lay-01-black.yaml"
        assert files.read(BLACK) == saved
        assert files.named(BLACK) == saved.value

        [gone] = files.save([LayerSave(BLACK, LayerFile(), saved.version)])

        assert (gone.value, gone.version) == (LayerFile(), "absent")
        assert not path_of(workspace, BLACK).exists()
        assert ref_of(workspace, BLACK) is None

    def test_an_empty_save_deletes_a_file_the_entry_does_not_name(
        self, workspace: Workspace, files: LayerFiles
    ) -> None:
        put(files, BLACK, text("Hi"))
        set_ref(workspace, BLACK, None)

        put(files, BLACK, LayerFile())

        assert not path_of(workspace, BLACK).exists()

    def test_a_save_keeps_the_files_comments(self, workspace: Workspace, files: LayerFiles) -> None:
        put(files, BLACK, text("Hi"))
        path = path_of(workspace, BLACK)
        path.write_bytes(b"# mine\n" + path.read_bytes())

        put(files, BLACK, text("Bye"))

        assert path.read_bytes() == b"# mine\nlayers:\n- id: a\n  type: text\n  text: Bye\n"

    @pytest.mark.parametrize("refused", ["stale", "no entry", "twice"])
    def test_one_refused_file_of_several_writes_none(
        self, workspace: Workspace, files: LayerFiles, refused: str
    ) -> None:
        version = put(files, BLACK, text("Old"))
        second, error = {
            "stale": (LayerSave(ELSEWHERE, text("New"), "an older version"), StaleVersionError),
            "no entry": (
                LayerSave(GalleryImage(OTHER, "nope"), text("New"), "absent"),
                EntryMissingError,
            ),
            "twice": (LayerSave(BLACK, text("Newer"), version), StaleVersionError),
        }[refused]

        with pytest.raises(error):
            files.save([LayerSave(BLACK, text("New"), version), second])

        assert files.read(BLACK).value == text("Old")
        assert ref_of(workspace, ELSEWHERE) is None

    def test_a_concurrent_save_waits_for_the_listings_lock_and_is_then_stale(
        self, workspace: Workspace, files: LayerFiles
    ) -> None:
        version = put(files, BLACK, text("Old"))
        started = threading.Event()

        def save_later() -> None:
            started.set()
            files.save([LayerSave(BLACK, text("Second"), version)])

        with ThreadPoolExecutor(1) as pool:
            with ListingDocuments(workspace).lock(LISTING):
                second = pool.submit(save_later)
                assert started.wait(5)
                with pytest.raises(TimeoutError):
                    second.result(timeout=0.2)
                files.save([LayerSave(BLACK, text("First"), version)])
            with pytest.raises(StaleVersionError):
                second.result(timeout=5)

        assert files.read(BLACK).value == text("First")

    def test_an_unreadable_file_is_refused_and_left_as_it_is(
        self, workspace: Workspace, files: LayerFiles
    ) -> None:
        put(files, BLACK, text("Hi"))
        path_of(workspace, BLACK).write_bytes(b"layers: [\n")

        with pytest.raises(UnreadableLayersError):
            files.read(BLACK)
        with pytest.raises(UnreadableLayersError):
            files.named(BLACK)
        with pytest.raises(StaleVersionError):
            files.save([LayerSave(BLACK, text("New"), "absent")])

        assert path_of(workspace, BLACK).read_bytes() == b"layers: [\n"


class TestComponentCounts:
    def test_an_unchanged_listing_is_counted_without_reading_its_files(
        self, files: LayerFiles, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        put(files, BLACK, BADGE)
        put(files, ELSEWHERE, BADGE)
        assert files.component_counts() == {"badge": 2}

        def refuse(*_args: object) -> LayerFile:
            raise AssertionError("re-read an unchanged listing's layer files")

        monkeypatch.setattr(files_module, "_parse", refuse)

        assert files.component_counts() == {"badge": 2}

    def test_changing_an_answer_leaves_the_remembered_counts_alone(self, files: LayerFiles) -> None:
        put(files, BLACK, BADGE)
        files.component_counts()["badge"] += 10

        assert files.component_counts() == {"badge": 1}

    def test_a_file_edited_by_hand_is_counted_at_once(
        self, workspace: Workspace, files: LayerFiles
    ) -> None:
        put(files, BLACK, BADGE)
        put(files, IVORY, BADGE)
        assert files.component_counts() == {"badge": 2}

        path_of(workspace, IVORY).write_text("layers: []\n", encoding="utf-8")

        assert files.component_counts() == {"badge": 1}

    def test_an_entry_that_stops_naming_its_file_is_counted_at_once(
        self, workspace: Workspace, files: LayerFiles
    ) -> None:
        put(files, BLACK, BADGE)
        assert files.component_counts() == {"badge": 1}

        set_ref(workspace, BLACK, None)

        assert files.component_counts() == {}

    def test_without_usage_no_layer_file_is_read(
        self, workspace: Workspace, files: LayerFiles, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        put(files, BLACK, BADGE)
        monkeypatch.setattr(LayerFiles, "component_counts", None)

        [summary] = list_components(workspace, include_usage=False)

        assert summary.usage_count == 0


def fail_on_write(monkeypatch: pytest.MonkeyPatch, failing: Path) -> None:
    write = files_module.write_bytes_atomic

    def failing_write(path: Path, data: bytes) -> None:
        if path == failing:
            raise OSError("disk full")
        write(path, data)

    monkeypatch.setattr(files_module, "write_bytes_atomic", failing_write)


class TestDeleteComponent:
    @pytest.fixture
    def rewritten(self, files: LayerFiles) -> list[LayerSave]:
        return [
            LayerSave(image, text("Detached"), put(files, image, BADGE))
            for image in (BLACK, ELSEWHERE)
        ]

    def test_two_listings_using_it_are_both_saved(
        self, workspace: Workspace, files: LayerFiles, rewritten: list[LayerSave]
    ) -> None:
        assert usages(workspace, "badge") == sorted([BLACK, ELSEWHERE])
        assert [summary.usage_count for summary in list_components(workspace)] == [2]

        delete_component(workspace, "badge", rewritten)

        assert [files.read(image).value for image in (BLACK, ELSEWHERE)] == [text("Detached")] * 2
        assert not workspace.graphic_component_file("badge").exists()

    def test_a_disk_error_part_way_keeps_the_component_and_every_file_whole(
        self,
        workspace: Workspace,
        files: LayerFiles,
        rewritten: list[LayerSave],
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        with monkeypatch.context() as patch:
            fail_on_write(patch, path_of(workspace, ELSEWHERE))
            with pytest.raises(OSError, match="disk full"):
                delete_component(workspace, "badge", rewritten)

        assert files.read(BLACK).value == text("Detached")
        assert files.read(ELSEWHERE).value == BADGE
        assert workspace.graphic_component_file("badge").exists()
        # Asking again from a fresh read finishes it.
        delete_component(workspace, "badge", rewritten[1:])
        assert files.read(ELSEWHERE).value == text("Detached")

    def test_an_orphan_file_never_blocks_it(self, workspace: Workspace, files: LayerFiles) -> None:
        put(files, BLACK, BADGE)
        set_ref(workspace, BLACK, None)

        delete_component(workspace, "badge", [])

        assert path_of(workspace, BLACK).exists()

    def test_a_named_file_that_is_missing_never_blocks_it(
        self, workspace: Workspace, files: LayerFiles
    ) -> None:
        put(files, BLACK, BADGE)
        path_of(workspace, BLACK).unlink()

        delete_component(workspace, "badge", [])

    @pytest.mark.parametrize(
        "damaged",
        [
            b"layers:\n- {id: a, type: component, component: badge, x: 1\n",
            b"layers:\n- {id: a, type: component, component: badge, x: 1, y: 1, tilt: 4}\n",
        ],
        ids=["not YAML", "an unknown key"],
    )
    def test_an_unreadable_file_that_may_use_it_refuses(
        self, workspace: Workspace, files: LayerFiles, damaged: bytes
    ) -> None:
        put(files, BLACK, BADGE)
        path_of(workspace, BLACK).write_bytes(damaged)

        with pytest.raises(UnreadableUserError, match=f"{LISTING} image {BLACK.entry} may use"):
            delete_component(workspace, "badge", [])

        assert workspace.graphic_component_file("badge").exists()
        assert usages(workspace, "badge") == []

    def test_an_unreadable_file_that_does_not_name_it_never_blocks_it(
        self, workspace: Workspace, files: LayerFiles
    ) -> None:
        put(files, BLACK, text("Hi"))
        path_of(workspace, BLACK).write_bytes(b"layers: [\n")

        delete_component(workspace, "badge", [])

    def test_an_unreadable_listing_whose_files_use_it_refuses(
        self, workspace: Workspace, files: LayerFiles
    ) -> None:
        """Without ``listing.yaml`` no file can be told from an orphan."""
        put(files, BLACK, BADGE)
        workspace.listing_file(LISTING).write_bytes(b"media: [\n")

        with pytest.raises(UnreadableUserError, match=r"listing\.yaml can't be read"):
            delete_component(workspace, "badge", [])

    def test_a_file_named_by_the_wrong_entry_refuses(
        self, workspace: Workspace, files: LayerFiles
    ) -> None:
        put(files, BLACK, BADGE)
        set_ref(workspace, BLACK, None)
        set_ref(workspace, IVORY, "./layers/flat-lay-01-black.yaml")

        with pytest.raises(UnreadableUserError, match="they must be in"):
            delete_component(workspace, "badge", [])

    def test_a_file_two_entries_name_is_its_own_images(
        self, workspace: Workspace, files: LayerFiles
    ) -> None:
        version = put(files, BLACK, BADGE)
        set_ref(workspace, IVORY, "./layers/flat-lay-01-black.yaml")

        with pytest.raises(UsagesChangedError, match=BLACK.entry):
            delete_component(workspace, "badge", [])
        delete_component(workspace, "badge", [LayerSave(BLACK, text("Detached"), version)])
