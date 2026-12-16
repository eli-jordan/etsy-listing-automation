"""Cut out the proofs a workspace saved on their key colour (ADR-0068, amended 2026-12-16).

Every sample proof, replaced proof and order version becomes the one file the app now keeps:
upscaled, transparent, at its listing's print size. One already cut out is left as it is, so
the script can be run again. About half a minute a proof.
"""

from __future__ import annotations

import argparse
from collections.abc import Iterator, Sequence
from pathlib import Path

from PIL import Image

from etsy_listings.core.ai.host import LOCAL_CLI_HOST
from etsy_listings.core.application.orders.design_files import print_ready
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.imaging.realesrgan import Upscaler, app_upscaler
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.orders.samples import PROOFS_DIR
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.trees import remove_tree
from etsy_listings.core.workspace.userpath import to_native_path
from etsy_listings.core.workspace.workspace import Workspace

OLD_CUTOUTS = ".cache/mockup-cutouts"


def saved_designs(workspace: Workspace) -> Iterator[tuple[str, Path]]:
    """Each design file with the listing it is for."""
    for name in workspace.listing_names():
        for path in sorted(workspace.listing_samples_dir(name).glob(f"s*/{PROOFS_DIR}/**/v*.png")):
            yield name, path
    for order in OrderStore(workspace).all_custom():
        folder = workspace.order_dir(order.receipt) / layout.ORDER_VERSIONS_DIR
        for path in sorted(folder.glob("v*.png")):
            yield order.listing, path


def cut_out_proofs(workspace: Workspace, upscaler: Upscaler, *, dry_run: bool) -> Iterator[str]:
    for listing, path in saved_designs(workspace):
        shown = path.relative_to(workspace.root).as_posix()
        try:
            with Image.open(path) as image:
                done = image.mode == "RGBA"
            if not done and not dry_run:
                write_bytes_atomic(
                    path, print_ready(workspace, listing, path.read_bytes(), upscaler)
                )
        except (UserFacingError, OSError) as exc:
            yield f"{shown}: left alone: {exc}"
        else:
            yield f"{shown}: {'already cut out' if done else 'cut out'}"
    if not dry_run and (old := workspace.root / OLD_CUTOUTS).is_dir():
        remove_tree(old)


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("workspace")
    parser.add_argument("--dry-run", action="store_true", help="report, and write nothing")
    args = parser.parse_args(argv)
    workspace = Workspace.discover(root_override=to_native_path(args.workspace))
    upscaler = app_upscaler(LOCAL_CLI_HOST)
    for line in cut_out_proofs(workspace, upscaler, dry_run=args.dry_run):
        print(("[dry run] " if args.dry_run else "") + line, flush=True)


if __name__ == "__main__":
    main()
