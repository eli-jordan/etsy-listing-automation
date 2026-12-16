"""Fulfilment: an approved order's print file and its Printify order (technical design,
*Print files and fulfilment*; ADR-0068; plan PRs 16 and 17).

1. **Check** the approved version with the print gates (against the garment's print area) plus
   the semi-transparency share. It was upscaled and cut out when it was saved
   (``design_files.py``), so it is the print file.
2. **Upload** it to Printify and create the order on hold.

A print file the design agent or the seller supplied is checked in its place. A failed step
blocks the order with its reason; the seller's **Retry now** returns it to the step, and the
``print_files`` job tries again. A print file that fails its checks can also be replaced
(**Supply a print file**, or an agent session that makes one) or sent as it is (**Print
anyway**), and the approved design the buyer saw never changes. A passing print file moves
the order to ``finishing``, and step 2 to ``on_hold_in_printify``. Nothing here sends an
order to production: the seller approves it in Printify (design.md, *Fulfilment*).
"""

from __future__ import annotations

import contextlib
import json
import logging
import shutil
from datetime import UTC, datetime
from pathlib import Path

from etsy_listings.core.application.orders.design_files import PrintArea, print_area
from etsy_listings.core.application.orders.printify_orders import (
    PrintifyFulfilment,
    cancel_printify_order,
    place_printify_order,
)
from etsy_listings.core.config.custom_designs import SEMI_TRANSPARENT_LIMIT
from etsy_listings.core.errors import ConflictError, UserFacingError
from etsy_listings.core.imaging.checks import print_file_problems, print_gate_problems
from etsy_listings.core.orders import CustomPart, OrderStore, new_event, transitions
from etsy_listings.core.orders.events import AppNote, NoteImage
from etsy_listings.core.orders.model import Event
from etsy_listings.core.orders.transitions import TransitionRefusedError
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)


def make_print_files(workspace: Workspace, *, now: datetime) -> None:
    """Step 1 of the ``print_files`` job: every approved order's print file, one at a time. An
    order that moves on meanwhile (cancelled on Etsy) keeps its new status."""
    store = OrderStore(workspace)
    for order in store.all_custom():
        if not transitions.allows(order, "print_file_ready"):
            continue
        try:
            make_print_file(workspace, order.receipt, at=now)
        except TransitionRefusedError:
            continue
        except Exception as exc:
            # Blocked, so the next run doesn't try it again every minute, and the seller
            # sees why.
            logger.exception("order %s: making its print file failed", order.receipt)
            with contextlib.suppress(TransitionRefusedError):
                detail = f"Making the print file failed: {exc}"
                transitions.blocked(store, order.receipt, cause="print_file", detail=detail, at=now)


def make_print_file(
    workspace: Workspace, receipt: int, *, at: datetime | None = None
) -> CustomPart:
    """Step 1 for one approved order: the approved version, or the print file supplied for it."""
    at = at or datetime.now(UTC)
    store = OrderStore(workspace)
    order = store.require_custom(receipt)
    transitions.require(order, "print_file_ready")
    folder = workspace.order_dir(receipt)
    try:
        candidate = _candidate(folder, order)
        problems = _problems(candidate, print_area(workspace, order.listing))
    except UserFacingError as failed:
        return transitions.blocked(store, receipt, cause="print_file", detail=str(failed), at=at)
    if problems:
        detail = f"The print file failed its checks: {' '.join(problems)}"
        note = "The print file that failed its checks."
        store.append(receipt, _shown(note, candidate.relative_to(folder), at))
        return transitions.blocked(
            store, receipt, cause="print_file", detail=detail, problems=problems, at=at
        )
    printed = folder / layout.ORDER_PRINT_DIR / layout.ORDER_PRINT_FILE
    printed.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(candidate, printed)
    supplied = candidate.name == layout.ORDER_SUPPLIED_PRINT_FILE
    what = "The supplied print file" if supplied else "The approved design is the print file; it"
    store.append(receipt, _shown(f"{what} passed its checks.", printed.relative_to(folder), at))
    return transitions.print_file_ready(store, receipt, at=at)


def _candidate(folder: Path, order: CustomPart) -> Path:
    """The print file supplied for the approved version, else that version."""
    prints, version = folder / layout.ORDER_PRINT_DIR, order.current_version
    supplied = prints / layout.ORDER_SUPPLIED_PRINT_FILE
    if _supplied_for(prints) == version and supplied.is_file():
        return supplied
    design = folder / layout.ORDER_VERSIONS_DIR / f"{version}.png"
    if version is None or not design.is_file():
        raise ConflictError(f"The approved version {version} has no design file to print.")
    return design


def _shown(note: str, image: Path, at: datetime) -> Event:
    shown = NoteImage(path=image.as_posix(), alt="The print file")
    return new_event(AppNote(note=note, images=[shown]), at)


def save_supplied_print_file(
    workspace: Workspace, receipt: int, image: bytes, version: str
) -> Path:
    """A print file made by hand for ``version``, which step 1 checks instead of that version
    once it is approved."""
    folder = workspace.order_dir(receipt) / layout.ORDER_PRINT_DIR
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / layout.ORDER_SUPPLIED_PRINT_FILE
    path.write_bytes(image)
    write_json_atomic(folder / layout.ORDER_SUPPLIED_PRINT_META, {"version": version})
    return path


def _print_file_blocked(order: CustomPart) -> str:
    """The approved version, while the order is blocked on its print file."""
    if transitions.blocked_on(order) != "print_file" or order.current_version is None:
        raise ConflictError(
            f"order {order.receipt} is {order.status}, not blocked on its print file"
        )
    return order.current_version


def supply_print_file(
    workspace: Workspace, receipt: int, image: bytes, *, at: datetime
) -> CustomPart:
    """**Supply a print file** on an order blocked on its print file: the PNG the seller
    uploaded, checked like the app's own; the Printify order follows when it passes."""
    print_file_problems(image)  # refuses what isn't an image
    store = OrderStore(workspace)
    with store.lock(receipt):
        version = _print_file_blocked(store.require_custom(receipt))
        save_supplied_print_file(workspace, receipt, image, version)
        note = f"You supplied a print file for {version}."
        store.append(receipt, new_event(AppNote(note=note), at))
    return recheck_supplied(workspace, receipt, at=at)


def recheck_supplied(workspace: Workspace, receipt: int, *, at: datetime) -> CustomPart:
    """A print file was supplied for an order blocked on its print file: back to approved,
    and step 1 at once, so the seller sees the checks pass or fail without waiting."""
    store = OrderStore(workspace)
    with store.lock(receipt):
        _print_file_blocked(store.require_custom(receipt))
        transitions.retried(store, receipt, at=at)
        return make_print_file(workspace, receipt, at=at)


def print_anyway(workspace: Workspace, receipt: int, *, at: datetime) -> CustomPart:
    """**Print anyway**: the print file that failed its checks goes to Printify as it is, and
    the timeline records the override with the checks it failed."""
    store = OrderStore(workspace)
    with store.lock(receipt):
        order = store.require_custom(receipt)
        _print_file_blocked(order)
        transitions.require(order, "print_anyway")
        problems = list(order.blocked_reason.problems) if order.blocked_reason else []
        folder = workspace.order_dir(receipt)
        failed = _candidate(folder, order)
        moved = transitions.print_anyway(store, receipt, at=at)
        printed = folder / layout.ORDER_PRINT_DIR / layout.ORDER_PRINT_FILE
        printed.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(failed, printed)
        note = "Printed anyway: you sent the print file to Printify without passing its checks."
        overridden = AppNote(note=note, override=True, problems=[*problems])
        store.append(receipt, new_event(overridden, at))
        return moved


def _supplied_for(folder: Path) -> str | None:
    """The version a supplied print file was made for."""
    try:
        meta = json.loads(read_bytes_retrying(folder / layout.ORDER_SUPPLIED_PRINT_META))
    except (OSError, ValueError):
        return None
    version = meta.get("version") if isinstance(meta, dict) else None
    return version if isinstance(version, str) else None


def _problems(candidate: Path, area: PrintArea) -> list[str]:
    return print_gate_problems(
        candidate.read_bytes(), semi_limit=SEMI_TRANSPARENT_LIMIT, required=area.required
    )


def fulfil_orders(
    workspace: Workspace,
    printify: PrintifyFulfilment,
    *,
    now: datetime,
) -> None:
    """The ``print_files`` job: each approved order's print file, then each finishing order's
    Printify order, then the Printify orders cancelled orders left. An order that fails for a
    reason that may pass (a timeout, Printify busy) is logged and tried again next run."""
    make_print_files(workspace, now=now)
    for order in OrderStore(workspace).all_custom():
        try:
            if transitions.allows(order, "printify_status on_hold"):
                place_printify_order(workspace, order.receipt, printify, at=now)
            elif transitions.was_cancelled(order) and order.printify_cancel_needed:
                cancel_printify_order(workspace, order.receipt, printify, at=now)
        except Exception:
            logger.exception("order %s: Printify step failed; trying again next run", order.receipt)
