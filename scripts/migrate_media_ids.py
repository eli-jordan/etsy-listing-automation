"""One-off migration to gallery entry ids (gallery overlays spec, *Migration and rollout*).

Gives every mockup entry in every listing an id, and renames each lockfile's Etsy image
refs from ``template:colour`` (or ``template``) to the id of the first entry with that
template and colour, so the next deploy uploads nothing it already uploaded. A second
entry on the same template and colour gets its own id and uploads on that deploy.

ADR-0073 retired one-off migration commands, so this is a script, deleted once the live
and sim workspaces are migrated. Stop the service and back up first.

    uv run python scripts/migrate_media_ids.py <workspace> [--dry-run]
"""

from __future__ import annotations

import argparse
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stage import StageApplyResult
from etsy_listings.core.engine.stages.etsy_media import (
    IMAGE_IDS_KEY,
    AppliedEtsyMedia,
    EtsyMediaStage,
)
from etsy_listings.core.workspace.listing_documents import ListingDocuments, with_entry_ids
from etsy_listings.core.workspace.workspace import Workspace


def _ids_by_old_ref(document: Mapping[str, Any]) -> dict[str, str]:
    """The ref each mockup had before ids, mapped to the first such entry's id."""
    ids: dict[str, str] = {}
    for entry in document.get("media") or []:
        if isinstance(entry, dict) and "template" in entry:
            colour = entry.get("colour")
            old = entry["template"] if colour is None else f"{entry['template']}:{colour}"
            ids.setdefault(old, entry["id"])
    return ids


def _renamed(lock: Lockfile, ids: Mapping[str, str]) -> Lockfile:
    """``lock`` itself when no ref needs renaming."""
    applied = lock.parse_applied_for(EtsyMediaStage.name, AppliedEtsyMedia)
    if applied is None:
        return lock

    def follow(ref: str) -> str:
        return ids.get(ref, ref)

    followed = AppliedEtsyMedia(
        manifest=tuple(e.model_copy(update={"ref": follow(e.ref)}) for e in applied.manifest),
        variation_images={c: follow(ref) for c, ref in applied.variation_images.items()},
    )
    known: dict[str, int] = lock.remote.get(IMAGE_IDS_KEY) or {}
    moved = {follow(ref): image for ref, image in known.items()}
    if followed == applied and moved == known:
        return lock
    return lock.fold(
        EtsyMediaStage.name,
        StageApplyResult(applied=followed.model_dump(mode="json"), remote={IMAGE_IDS_KEY: moved}),
    )


def migrate_listing(workspace: Workspace, name: str, *, dry_run: bool) -> str:
    documents = ListingDocuments(workspace)
    with documents.lock(name):
        current = documents.read(name)
        identified = with_entry_ids(current)
        if identified == current:
            # A second run: the refs may already be ids, which an old ref can spell.
            return f"{name}: already migrated"
        path = workspace.lock_file(name)
        lock = Lockfile.read(path)
        renamed = None if lock is None else _renamed(lock, _ids_by_old_ref(identified))
        if not dry_run:
            # The lockfile first, so a crash before the listing is written is retried.
            if renamed is not None and renamed is not lock:
                renamed.write(path)
            documents.edit(name, lambda _: identified)
    refs = "image refs renamed" if renamed is not lock else "no image refs to rename"
    return f"{name}: ids added, {refs}"


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("workspace", type=Path)
    parser.add_argument("--dry-run", action="store_true", help="report, and write nothing")
    args = parser.parse_args(argv)
    workspace = Workspace.discover(root_override=args.workspace)
    for name in workspace.listing_names():
        if ListingDocuments(workspace).exists(name):
            line = migrate_listing(workspace, name, dry_run=args.dry_run)
            print(("would: " if args.dry_run else "") + line)


if __name__ == "__main__":
    main()
