"""Fulfilment: an approved order's print file and its Printify order (technical design,
*Print files and fulfilment*; ADR-0068; plan PRs 16 and 17).

1. **Upscale** the approved version 4x with realesrgan-ncnn-vulkan.
2. **Cut out** its key colour into the 4500x5400 print canvas.
3. **Check** it with the print gates plus the semi-transparency share.
4. **Upload** the print file to Printify and create the order on hold.

A print file the design agent supplied with ``design print-file`` skips steps 1 and 2. A
failed step blocks the order with its reason; the seller's **Retry now** returns it to the
step, and the ``print_files`` job tries again. A passing print file moves the order to
``finishing``, and step 4 to ``on_hold_in_printify``. Nothing here sends an order to
production: the seller approves it in Printify (design.md, *Fulfilment*).
"""

from __future__ import annotations

import contextlib
import json
import logging
import shutil
from datetime import UTC, datetime
from pathlib import Path

from etsy_listings.core.application.orders.printify_orders import (
    PrintifyFulfilment,
    cancel_printify_order,
    place_printify_order,
)
from etsy_listings.core.config.custom_designs import PrintFileSettings
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.imaging.checks import print_gate_problems
from etsy_listings.core.imaging.cutout import cut_out
from etsy_listings.core.imaging.realesrgan import UpscaleError, Upscaler
from etsy_listings.core.orders import Order, OrderStore, new_event, transitions
from etsy_listings.core.orders.transitions import TransitionRefusedError
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import read_bytes_retrying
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
    for order in store.all():
        if order.status != "approved":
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
    workspace: Workspace, receipt: int, upscaler: Upscaler, *, at: datetime | None = None
) -> Order:
    at = at or datetime.now(UTC)
    store = OrderStore(workspace)
    order = store.require(receipt)
    if order.status != "approved":
        raise TransitionRefusedError(receipt, "print_file_ready", order.status)
    folder = workspace.order_dir(receipt) / layout.ORDER_PRINT_DIR
    supplied = folder / layout.ORDER_SUPPLIED_PRINT_FILE
    try:
        if _supplied_for(folder) == order.current_version and supplied.is_file():
            candidate = supplied
        else:
            candidate = _upscaled_and_cut(order, folder, upscaler)
        _check(candidate, workspace.capture_settings().custom_designs.print_files)
    except _StepFailedError as failed:
        return transitions.blocked(store, receipt, cause="print_file", detail=str(failed), at=at)
    printed = folder / layout.ORDER_PRINT_FILE
    if candidate == supplied:
        shutil.copyfile(supplied, printed)
        note = "The supplied print file passed its checks."
    else:
        candidate.replace(printed)
        note = "The app upscaled and cut out the approved design; the print file passed its checks."
    store.append(receipt, new_event("app", at, note=note))
    return transitions.print_file_ready(store, receipt, at=at)


def _supplied_for(folder: Path) -> str | None:
    """The version a supplied print file was made for."""
    try:
        meta = json.loads(read_bytes_retrying(folder / layout.ORDER_SUPPLIED_PRINT_META))
    except (OSError, ValueError):
        return None
    version = meta.get("version") if isinstance(meta, dict) else None
    return version if isinstance(version, str) else None


def _upscaled_and_cut(order: Order, folder: Path, upscaler: Upscaler) -> Path:
    version = order.current_version
    source = folder.parent / layout.ORDER_VERSIONS_DIR / f"{version}.png"
    if version is None or not source.is_file():
        raise _StepFailedError(f"The approved version {version} has no design file to print.")
    folder.mkdir(parents=True, exist_ok=True)
    upscaled = folder / layout.ORDER_UPSCALED_FILE
    try:
        upscaler.upscale(source, upscaled)
    except UpscaleError as exc:
        raise _StepFailedError(str(exc)) from exc
    cut = folder / _CUT_FILE
    try:
        cut_out(upscaled, cut)
    except (ValueError, OSError) as exc:
        raise _StepFailedError(f"Cutting out the key colour failed: {exc}.") from exc
    return cut


def _check(candidate: Path, settings: PrintFileSettings) -> None:
    try:
        limit = settings.semi_transparent_limit
        problems = print_gate_problems(candidate.read_bytes(), semi_limit=limit)
    except RefusedError as exc:
        raise _StepFailedError(str(exc)) from exc
    if problems:
        raise _StepFailedError(f"The print file failed its checks: {' '.join(problems)}")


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
    for order in OrderStore(workspace).all():
        try:
            if order.status == "finishing":
                place_printify_order(workspace, order.receipt, printify, at=now)
            elif order.status == "cancelled" and order.printify_cancel_needed:
                cancel_printify_order(workspace, order.receipt, printify, at=now)
        except Exception:
            logger.exception("order %s: Printify step failed; trying again next run", order.receipt)
