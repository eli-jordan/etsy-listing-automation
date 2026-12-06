"""The common-copy files a family of messages takes its text from, for both families: which
files serve it, the packaged shop defaults, revision-checked saves and numbered new files."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from typing import Any

import pytest

from etsy_listings.core.application.buyer_messages import BUYER_MESSAGES
from etsy_listings.core.application.follow_ups.templates import FOLLOW_UP_MESSAGES
from etsy_listings.core.application.message_files import (
    MessageFamily,
    MessageFileError,
    MessageFileMissingError,
    MessageFileStaleError,
    create_file,
    list_files,
    read_file,
    save_file,
    write_missing_defaults,
)
from etsy_listings.core.workspace.revisions import ABSENT_REVISION, read_revisioned
from etsy_listings.core.workspace.workspace import Workspace

Family = MessageFamily[Any]


@pytest.fixture(params=[BUYER_MESSAGES, FOLLOW_UP_MESSAGES], ids=["buyer", "follow-up"])
def family(request: pytest.FixtureRequest) -> Family:
    chosen: Family = request.param
    return chosen


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


def _write(workspace: Workspace, ref: str, text: str) -> str:
    path = workspace.root / ref
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.encode())
    return read_revisioned(path)[1]


def _description(workspace: Workspace) -> str:
    ref = "common-copy/care.md"
    _write(workspace, ref, "---\ntitle: Care\ntargets: [description]\n---\nWash cold.\n")
    return ref


class TestReading:
    def test_an_unwritten_shop_default_reads_as_the_packaged_copy(
        self, family: Family, workspace: Workspace
    ) -> None:
        kind = family.kinds[0]
        ref = family.default_refs[kind]

        [file] = [f for f in list_files(family, workspace) if f.ref == ref]

        assert (file.revision, file.kinds) == (ABSENT_REVISION, (kind,))
        assert file.document.body == file.default_body == family.default_body(kind)

    def test_lists_only_the_files_that_serve_the_family(
        self, family: Family, workspace: Workspace
    ) -> None:
        other = FOLLOW_UP_MESSAGES if family is BUYER_MESSAGES else BUYER_MESSAGES
        description = _description(workspace)
        shared = f"common-copy/{family.kinds[0]}-shared.md"
        _write(
            workspace,
            shared,
            f"---\ntitle: Shared\ntargets: [{family.target}, {family.kinds[0]}]\n---\nHi\n",
        )
        foreign = create_file(other, workspace, other.kinds[0], body="Hi").ref

        refs = {f.ref for f in list_files(family, workspace)}

        assert shared in refs
        assert set(family.default_refs.values()) <= refs
        assert description not in refs
        assert foreign not in refs

    def test_a_file_that_cant_be_read_is_none(self, family: Family, workspace: Workspace) -> None:
        broken = f"{family.directory}/broken.md"
        _write(workspace, broken, "no front matter")

        assert read_file(family, workspace, broken) is None
        assert read_file(family, workspace, f"{family.directory}/gone.md") is None
        assert read_file(family, workspace, "common-copy/../shop.yaml") is None
        assert read_file(family, workspace, _description(workspace)) is None


class TestSaving:
    def test_a_save_keeps_the_front_matter(self, family: Family, workspace: Workspace) -> None:
        made = create_file(family, workspace, family.kinds[0], body="Hi")

        saved = save_file(
            family,
            workspace,
            made.ref,
            body="Hi {buyer_first_name}",
            expected_revision=made.revision,
        )

        text = (workspace.root / made.ref).read_text(encoding="utf-8")
        assert text.startswith(f"---\ntitle: {family.titles[family.kinds[0]]} 2\n")
        assert text.endswith("---\nHi {buyer_first_name}\n")
        assert saved.document.body == "Hi {buyer_first_name}"
        assert saved.revision != made.revision

    def test_a_stale_save_overwrites_nothing(self, family: Family, workspace: Workspace) -> None:
        ref = create_file(family, workspace, family.kinds[0], body="Hi").ref
        before = (workspace.root / ref).read_bytes()

        with pytest.raises(MessageFileStaleError, match="nothing overwritten"):
            save_file(family, workspace, ref, body="Again", expected_revision="old")

        assert (workspace.root / ref).read_bytes() == before

    def test_an_unknown_placeholder_is_refused(self, family: Family, workspace: Workspace) -> None:
        made = create_file(family, workspace, family.kinds[0], body="Hi")

        with pytest.raises(MessageFileError, match=r"\{pet_colour\}"):
            save_file(
                family, workspace, made.ref, body="{pet_colour}", expected_revision=made.revision
            )
        with pytest.raises(MessageFileError, match=r"\{pet_colour\}"):
            create_file(family, workspace, family.kinds[0], body="{pet_colour}")

        assert not (workspace.root / family.directory / f"{family.kinds[0]}-3.md").exists()

    def test_a_file_of_no_such_family_is_never_saved_over(
        self, family: Family, workspace: Workspace
    ) -> None:
        ref = _description(workspace)
        revision = read_revisioned(workspace.root / ref)[1]

        with pytest.raises(MessageFileError, match=f"not a {family.name}"):
            save_file(family, workspace, ref, body="Hi", expected_revision=revision)

    def test_a_file_that_isnt_there_is_missing(self, family: Family, workspace: Workspace) -> None:
        ref = f"{family.directory}/gone.md"

        with pytest.raises(MessageFileMissingError, match="file not found"):
            save_file(family, workspace, ref, body="Hi", expected_revision=ABSENT_REVISION)

        assert not (workspace.root / ref).exists()

    def test_a_ref_outside_common_copy_is_refused(
        self, family: Family, workspace: Workspace
    ) -> None:
        with pytest.raises(MessageFileError, match="common-copy"):
            save_file(
                family, workspace, "common-copy/../shop.yaml", body="Hi", expected_revision="x"
            )


class TestCreating:
    def test_takes_the_first_free_number_titled_after_the_message(
        self, family: Family, workspace: Workspace
    ) -> None:
        kind = family.kinds[0]
        _write(workspace, f"{family.directory}/{kind}-3.md", "someone else's")

        first = create_file(family, workspace, kind, body="Hi {buyer_first_name}")
        second = create_file(family, workspace, kind, body="Hello")

        assert first.ref == f"{family.directory}/{kind}-2.md"
        assert first.document.title == f"{family.titles[kind]} 2"
        assert first.document.targets == (family.target, kind)
        assert first.document.body == "Hi {buyer_first_name}"
        assert second.ref == f"{family.directory}/{kind}-4.md"

    def test_creates_racing_for_a_number_each_get_their_own(
        self, family: Family, workspace: Workspace
    ) -> None:
        kind = family.kinds[0]
        racers = 6
        start = Barrier(racers)

        def make(n: int) -> str:
            start.wait()
            return create_file(family, workspace, kind, body=f"Racer {n}").ref

        with ThreadPoolExecutor(racers) as pool:
            refs = list(pool.map(make, range(racers)))

        expected = {f"{family.directory}/{kind}-{n}.md" for n in range(2, 2 + racers)}
        assert set(refs) == expected
        assert {_body(family, workspace, ref) for ref in refs} == {
            f"Racer {n}" for n in range(racers)
        }


def _body(family: Family, workspace: Workspace, ref: str) -> str:
    file = read_file(family, workspace, ref)
    assert file is not None
    return file.document.body


def test_setup_writes_the_missing_shop_defaults_once(family: Family, workspace: Workspace) -> None:
    kind = family.kinds[0]
    _write(workspace, family.default_refs[kind], "the seller's own")

    first = write_missing_defaults(family, workspace.root)
    again = write_missing_defaults(family, workspace.root)

    assert first == tuple(family.default_refs[k] for k in family.kinds[1:])
    assert again == ()
    assert (workspace.root / family.default_refs[kind]).read_bytes() == b"the seller's own"
    later = family.default_refs[family.kinds[1]]
    assert (workspace.root / later).read_bytes() == family.default_text(family.kinds[1]).encode()
