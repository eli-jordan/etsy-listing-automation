import os
import sys
from pathlib import Path

import pytest

from etsy_listings.core.workspace.file_version import file_version, tree_version


def test_file_versions_detect_same_size_writes_even_with_restored_mtime(tmp_path):
    path = tmp_path / "map.npz"
    path.write_bytes(b"original")
    original = path.stat()
    previous = file_version(path)
    assert file_version(path) == previous
    for value in [b"changed1", b"changed2", b"changed3"]:
        path.write_bytes(value)
        os.utime(path, ns=(original.st_atime_ns, original.st_mtime_ns))
        current = file_version(path)
        assert current != previous
        assert file_version(path) == current
        previous = current


def test_a_tree_version_holds_until_a_file_under_it_is_added_changed_or_removed(tmp_path):
    nested = tmp_path / "renderer" / "maps"
    nested.mkdir(parents=True)
    (tmp_path / "template.yaml").write_text("kind: single\n", encoding="utf-8")
    deep = nested / "current.json"
    deep.write_text("{}", encoding="utf-8")
    first = tree_version(tmp_path)
    assert tree_version(tmp_path) == first

    deep.write_text('{"generation": "b"}', encoding="utf-8")
    changed = tree_version(tmp_path)
    assert changed != first

    added = nested / "new.npz"
    added.write_bytes(b"x")
    assert tree_version(tmp_path) != changed

    added.unlink()
    assert tree_version(tmp_path) == changed


def test_a_tree_version_misses_a_same_size_rewrite_that_keeps_the_mtime(tmp_path):
    path = tmp_path / "template.yaml"
    path.write_bytes(b"kind: one\n")
    original = path.stat()
    before = tree_version(tmp_path)
    path.write_bytes(b"kind: two\n")
    os.utime(path, ns=(original.st_atime_ns, original.st_mtime_ns))
    assert tree_version(tmp_path) == before


def test_a_missing_directory_has_an_empty_tree_version(tmp_path):
    assert tree_version(tmp_path / "gone") == ()


def test_a_symlinked_directory_is_followed_once_and_sees_its_files_change(tmp_path):
    real = tmp_path / "real"
    real.mkdir()
    (real / "photo.png").write_bytes(b"one")
    template = tmp_path / "template"
    template.mkdir()
    try:
        (template / "alias").symlink_to(real, target_is_directory=True)
        (template / "loop").symlink_to(template, target_is_directory=True)
    except OSError:
        pytest.skip("this machine cannot create symlinks")
    before = tree_version(template)

    (real / "photo.png").write_bytes(b"three")

    assert [Path(path).name for path, _, _ in before] == ["photo.png"]
    assert tree_version(template) != before


def test_file_versions_detect_overwrites_while_another_writer_remains_open(tmp_path):
    path = tmp_path / "map.npz"
    path.write_bytes(b"original")
    original = path.stat()
    with path.open("r+b"):
        previous = file_version(path)
        for value in (b"changed1", b"changed2", b"changed3"):
            path.write_bytes(value)
            os.utime(path, ns=(original.st_atime_ns, original.st_mtime_ns))
            current = file_version(path)
            assert current != previous
            assert file_version(path) == current
            previous = current


def test_a_plain_folder_is_walked_from_its_listing_without_a_stat_of_its_own(tmp_path, monkeypatch):
    renderer = tmp_path / "_renderer" / "maps" / "generations" / "a"
    renderer.mkdir(parents=True)
    (tmp_path / "template.yaml").write_bytes(b"kind: single\n")
    (renderer / "manifest.json").write_bytes(b"{}")

    def no_stat(self, **_kwargs):
        raise AssertionError(f"stat of {self}")

    monkeypatch.setattr(Path, "stat", no_stat)
    names = [Path(path).name for path, _, _ in tree_version(tmp_path)]

    assert names == ["manifest.json", "template.yaml"]


def test_a_skipped_folder_is_not_walked_and_its_edits_are_not_seen(tmp_path):
    derived = tmp_path / "_renderer" / "derived"
    derived.mkdir(parents=True)
    (derived / "cache.png").write_bytes(b"one")
    (tmp_path / "photo.png").write_bytes(b"photo")
    before = tree_version(tmp_path, skip_dirs=frozenset({"derived"}))

    (derived / "cache.png").write_bytes(b"three")

    assert [Path(path).name for path, _, _ in before] == ["photo.png"]
    assert tree_version(tmp_path, skip_dirs=frozenset({"derived"})) == before


@pytest.mark.skipif(sys.platform != "win32", reason="junctions are a Windows feature")
def test_a_junction_back_to_its_own_folder_ends_the_walk(tmp_path):
    import _winapi

    template = tmp_path / "template"
    template.mkdir()
    (template / "photo.png").write_bytes(b"one")
    _winapi.CreateJunction(str(template), str(template / "loop"))

    names = [Path(path).name for path, _, _ in tree_version(template)]

    assert names.count("photo.png") == 1


def test_links_back_to_the_root_or_a_folder_above_them_are_not_walked_again(tmp_path):
    template = tmp_path / "template"
    nested = template / "a" / "b"
    nested.mkdir(parents=True)
    (template / "photo.png").write_bytes(b"one")
    (nested / "mask.png").write_bytes(b"two")
    try:
        (template / "a" / "to-root").symlink_to(template, target_is_directory=True)
        (nested / "to-parent").symlink_to(template / "a", target_is_directory=True)
    except OSError:
        pytest.skip("this machine cannot create symlinks")

    names = sorted(Path(path).name for path, _, _ in tree_version(template))

    assert names == ["mask.png", "photo.png"]
