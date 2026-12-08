"""Fulfilment: an approved order's print file and its Printify order (technical design,
*Print files and fulfilment*; ADR-0068; plan PRs 16 and 17).

1. **Upscale** the approved version 4x with realesrgan-ncnn-vulkan.
2. **Cut out** its key colour into a canvas the size of the garment's print area.
3. **Check** it with the print gates (against that print area) plus the semi-transparency
   share.
4. **Upload** the print file to Printify and create the order on hold.

A print file the design agent or the seller supplied skips steps 1 and 2. A failed step
blocks the order with its reason; the seller's **Retry now** returns it to the step, and the
``print_files`` job tries again. A print file that fails its checks can also be replaced
(**Supply a print file**, or an agent session that makes one) or sent as it is (**Print
anyway**), and the approved design the buyer saw never changes. A passing print file moves
the order to ``finishing``, and step 4 to ``on_hold_in_printify``. Nothing here sends an
order to production: the seller approves it in Printify (design.md, *Fulfilment*).
"""

from __future__ import annotations

import contextlib
import json
import logging
import shutil
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from etsy_listings.core.application.orders.printify_orders import (
    PrintifyFulfilment,
    cancel_printify_order,
    place_printify_order,
)
from etsy_listings.core.config.custom_designs import SEMI_TRANSPARENT_LIMIT
from etsy_listings.core.config.listing_validation import required_design_pixels
from etsy_listings.core.errors import ConflictError, RefusedError, UserFacingError
from etsy_listings.core.imaging.checks import print_file_problems, print_gate_problems
from etsy_listings.core.imaging.cutout import cut_out
from etsy_listings.core.imaging.realesrgan import UpscaleError, Upscaler
from etsy_listings.core.orders import CustomPart, OrderStore, new_event, transitions
from etsy_listings.core.orders.events import AppNote, NoteImage
from etsy_listings.core.orders.transitions import TransitionRefusedError
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

_CUT_FILE = "cut.png"
"""Step 2's output, renamed to the print file once it passes its gates."""


class _StepFailedError(Exception):
    """A step failed; the message is the blocked order's reason."""


def make_print_files(workspace: Workspace, upscaler: Upscaler, *, now: datetime) -> None:
    """Steps 1 to 3 of the ``print_files`` job: every approved order's print file, one at a
    time. An order
    that moves on meanwhile (cancelled on Etsy while it upscales) keeps its new status."""
    store = OrderStore(workspace)
    for order in store.all_custom():
        if not transitions.allows(order, "print_file_ready"):
            continue
        try:
            make_print_file(workspace, order.receipt, upscaler, at=now)
        except TransitionRefusedError:
            continue
        except Exception as exc:
            # Blocked, so the next run doesn't upscale it again every minute, and the seller
            # sees why.
            logger.exception("order %s: making its print file failed", order.receipt)
            with contextlib.suppress(TransitionRefusedError):
                detail = f"Making the print file failed: {exc}"
                transitions.blocked(store, order.receipt, cause="print_file", detail=detail, at=now)


def make_print_file(
    workspace: Workspace, receipt: int, upscaler: Upscaler | None, *, at: datetime | None = None
) -> CustomPart:
    """Steps 1 to 3 for one approved order. ``upscaler`` is ``None`` when the caller knows a
    print file was supplied for the approved version."""
    at = at or datetime.now(UTC)
    store = OrderStore(workspace)
    order = store.require_custom(receipt)
    transitions.require(order, "print_file_ready")
    folder = workspace.order_dir(receipt) / layout.ORDER_PRINT_DIR
    supplied = folder / layout.ORDER_SUPPLIED_PRINT_FILE
    try:
        area = _print_area(workspace, order)
        if _supplied_for(folder) == order.current_version and supplied.is_file():
            candidate = supplied
        else:
            candidate = _upscaled_and_cut(order, folder, upscaler, area)
        problems = _problems(candidate, area)
    except _StepFailedError as failed:
        return transitions.blocked(store, receipt, cause="print_file", detail=str(failed), at=at)
    if problems:
        detail = f"The print file failed its checks: {' '.join(problems)}"
        made = _made_images(folder, candidate, supplied)
        note = "The print file that failed its checks."
        store.append(receipt, new_event(AppNote(note=note, images=made), at))
        return transitions.blocked(
            store, receipt, cause="print_file", detail=detail, problems=problems, at=at
        )
    printed = folder / layout.ORDER_PRINT_FILE
    if candidate == supplied:
        shutil.copyfile(supplied, printed)
        note = "The supplied print file passed its checks."
    else:
        candidate.replace(printed)
        note = "The app upscaled and cut out the approved design; the print file passed its checks."
    made = _made_images(folder, printed, supplied)
    store.append(receipt, new_event(AppNote(note=note, images=made), at))
    return transitions.print_file_ready(store, receipt, at=at)


def _made_images(folder: Path, printed: Path, supplied: Path) -> list[NoteImage]:
    """The upscaled design (unless the print file was supplied) and the print file, for the
    timeline to show."""
    made = []
    upscaled = folder / layout.ORDER_UPSCALED_FILE
    if printed != supplied and upscaled.is_file():
        made.append(NoteImage(path=_in_order(upscaled), alt="The upscaled design"))
    made.append(NoteImage(path=_in_order(printed), alt="The print file"))
    return made


def _in_order(path: Path) -> str:
    return f"{layout.ORDER_PRINT_DIR}/{path.name}"


@dataclass(frozen=True)
class _PrintArea:
    canvas: tuple[int, int]
    """The print area in pixels, which the cutout fills."""
    required: tuple[int, int]
    """The least a print file may have: the print area less the resolution tolerance."""


def _print_area(workspace: Workspace, order: CustomPart) -> _PrintArea:
    """From the listing's garment profile, the same print area its stock listings print on."""
    try:
        profile = workspace.load_garment_profile(
            workspace.load_listing(order.listing).garment_profile
        )
    except (OSError, ValueError, UserFacingError) as exc:
        raise _StepFailedError(f"The listing's garment profile doesn't load: {exc}") from exc
    area = profile.print_area
    return _PrintArea(canvas=(area.width, area.height), required=required_design_pixels(profile))


def save_supplied_print_file(
    workspace: Workspace, receipt: int, image: bytes, version: str
) -> Path:
    """A print file made by hand for ``version``, which step 3 checks instead of upscaling
    and cutting out that version once it is approved."""
    folder = workspace.order_dir(receipt) / layout.ORDER_PRINT_DIR
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / layout.ORDER_SUPPLIED_PRINT_FILE
    path.write_bytes(image)
    write_json_atomic(folder / layout.ORDER_SUPPLIED_PRINT_META, {"version": version})
    return path


class PrintFileNotBlockedError(ConflictError):
    def __init__(self, order: CustomPart) -> None:
        super().__init__(f"order {order.receipt} is {order.status}, not blocked on its print file")


def _print_file_blocked(order: CustomPart) -> str:
    """The approved version, while the order is blocked on its print file."""
    if transitions.blocked_on(order) != "print_file" or order.current_version is None:
        raise PrintFileNotBlockedError(order)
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
    and step 3 at once, so the seller sees the checks pass or fail without waiting."""
    store = OrderStore(workspace)
    with store.lock(receipt):
        _print_file_blocked(store.require_custom(receipt))
        transitions.retried(store, receipt, at=at)
        return make_print_file(workspace, receipt, None, at=at)


def print_anyway(workspace: Workspace, receipt: int, *, at: datetime) -> CustomPart:
    """**Print anyway**: the print file that failed its checks goes to Printify as it is, and
    the timeline records the override with the checks it failed."""
    store = OrderStore(workspace)
    with store.lock(receipt):
        order = store.require_custom(receipt)
        _print_file_blocked(order)
        transitions.require(order, "print_anyway")
        problems = list(order.blocked_reason.problems) if order.blocked_reason else []
        folder = workspace.order_dir(receipt) / layout.ORDER_PRINT_DIR
        failed = _failed_file(folder, order)
        if failed is None:
            raise NothingToPrintError(order)
        moved = transitions.print_anyway(store, receipt, at=at)
        shutil.copyfile(failed, folder / layout.ORDER_PRINT_FILE)
        note = "Printed anyway: you sent the print file to Printify without passing its checks."
        overridden = AppNote(note=note, override=True, problems=[*problems])
        store.append(receipt, new_event(overridden, at))
        return moved


class NothingToPrintError(ConflictError):
    def __init__(self, order: CustomPart) -> None:
        super().__init__(f"order {order.receipt} has no print file that failed its checks to print")


def _failed_file(folder: Path, order: CustomPart) -> Path | None:
    supplied = folder / layout.ORDER_SUPPLIED_PRINT_FILE
    if _supplied_for(folder) == order.current_version and supplied.is_file():
        return supplied
    cut = folder / _CUT_FILE
    return cut if cut.is_file() else None


def _supplied_for(folder: Path) -> str | None:
    """The version a supplied print file was made for."""
    try:
        meta = json.loads(read_bytes_retrying(folder / layout.ORDER_SUPPLIED_PRINT_META))
    except (OSError, ValueError):
        return None
    version = meta.get("version") if isinstance(meta, dict) else None
    return version if isinstance(version, str) else None


def _upscaled_and_cut(
    order: CustomPart, folder: Path, upscaler: Upscaler | None, area: _PrintArea
) -> Path:
    version = order.current_version
    source = folder.parent / layout.ORDER_VERSIONS_DIR / f"{version}.png"
    if version is None or not source.is_file():
        raise _StepFailedError(f"The approved version {version} has no design file to print.")
    if upscaler is None:
        raise _StepFailedError(f"No print file was supplied for {version}.")
    folder.mkdir(parents=True, exist_ok=True)
    upscaled = folder / layout.ORDER_UPSCALED_FILE
    try:
        upscaler.upscale(source, upscaled)
    except UpscaleError as exc:
        raise _StepFailedError(str(exc)) from exc
    cut = folder / _CUT_FILE
    try:
        cut_out(upscaled, cut, area.canvas)
    except (ValueError, OSError) as exc:
        raise _StepFailedError(f"Cutting out the key colour failed: {exc}.") from exc
    return cut


def _problems(candidate: Path, area: _PrintArea) -> list[str]:
    try:
        return print_gate_problems(
            candidate.read_bytes(),
            semi_limit=SEMI_TRANSPARENT_LIMIT,
            required=area.required,
        )
    except RefusedError as exc:
        raise _StepFailedError(str(exc)) from exc


def fulfil_orders(
    workspace: Workspace,
    upscaler: Upscaler,
    printify: PrintifyFulfilment,
    *,
    now: datetime,
) -> None:
    """The ``print_files`` job: each approved order's print file, then each finishing order's
    Printify order, then the Printify orders cancelled orders left. An order that fails for a
    reason that may pass (a timeout, Printify busy) is logged and tried again next run."""
    make_print_files(workspace, upscaler, now=now)
    for order in OrderStore(workspace).all_custom():
        try:
            if order.status == "finishing":
                place_printify_order(workspace, order.receipt, printify, at=now)
            elif order.status == "cancelled" and order.printify_cancel_needed:
                cancel_printify_order(workspace, order.receipt, printify, at=now)
        except Exception:
            logger.exception("order %s: Printify step failed; trying again next run", order.receipt)
