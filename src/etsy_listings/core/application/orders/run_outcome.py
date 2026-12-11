"""What a design run's work does to its order: its versions, its photo check, a print file it
supplies and how it ends, each moved through the transition table (ADR-0065)."""

from __future__ import annotations

import logging
from datetime import datetime
from pathlib import Path
from typing import Final, Protocol

from etsy_listings.core.application.orders.fulfilment import (
    recheck_supplied,
    save_supplied_print_file,
    supply_print_file,
)
from etsy_listings.core.clients.t3 import ThreadRun
from etsy_listings.core.errors import ConflictError
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.events import AppNote
from etsy_listings.core.orders.model import BlockCause, CustomPart, new_event
from etsy_listings.core.orders.runs import RunRecord, output_text
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

PHOTO_ACCEPTED: Final = "The seller accepted the buyer's photo in a seller session."
NO_VERSIONS: Final = "The design run ended without saving a version."
NO_CROP: Final = (
    "The photo check passed the photo but saved no crop of it, so the design runs would have "
    "nothing to work from."
)


class RunRequests(Protocol):
    """The design run a seller session's accepted photo asks for."""

    def generate(self, receipt: int, *, notes: str, at: datetime) -> None: ...


def wanted(record: RunRecord, order: CustomPart) -> bool:
    """Whether the run's work still moves its order. A design run works while its order is in
    the run's step and, once its first version moved the order on to review
    (:func:`version_saved`), until the seller picks a version. A ``print-file`` job, once
    sent, is left to finish. A ``classify`` run left from before reading turns is the reading
    job's to take over."""
    if record.job == "print-file":
        return record.state != "queued" or transitions.blocked_on(order) == "print_file"
    if record.job not in ("photo-check", "generate", "edit"):
        return True
    if transitions.in_run_step(order, record.job):
        return True
    return bool(record.versions) and transitions.versions_in_review(order)


def version_saved(store: OrderStore, record: RunRecord, version: str, *, at: datetime) -> None:
    """``record`` saved ``version``, its first when ``record.versions`` is empty. The first
    version a run saves on an order still generating is the proof the order waits on, so the
    order moves on to review while the run carries on. A seller session's version on an order
    that needs a photo accepts the buyer's photo."""
    receipt = record.order_receipt
    order = store.require_custom(receipt)
    if record.job == "session" and transitions.awaiting_photo(order):
        _accept_photo(store, record, at)
        transitions.run_finished(store, receipt, at=at, current=version)
    elif not record.versions and transitions.allows(order, "run_finished"):
        transitions.run_finished(store, receipt, at=at, current=version)


def session_photo_checked(
    store: OrderStore,
    record: RunRecord,
    *,
    problem: str | None,
    runs: RunRequests,
    at: datetime,
) -> None:
    """A seller session's photo check on an order that needs a photo (the caller has made
    sure it does): a problem rewrites the sentence the photo request quotes; none accepts the
    photo and queues the generate run."""
    receipt = record.order_receipt
    if problem is not None:
        store.update_custom(receipt, lambda o: o.model_copy(update={"photo_problem": problem}))
        return
    _accept_photo(store, record, at)
    runs.generate(receipt, notes=PHOTO_ACCEPTED, at=at)


def _accept_photo(store: OrderStore, record: RunRecord, at: datetime) -> None:
    store.append(record.order_receipt, new_event(AppNote(run=record.id, note=PHOTO_ACCEPTED), at))
    transitions.photo_accepted(store, record.order_receipt, at=at)


def print_file_supplied(
    workspace: Workspace, record: RunRecord, image: bytes, problems: list[str], *, at: datetime
) -> Path:
    """The print file a run made by hand. A seller session on an order blocked on its print
    file supplies it as the seller would; a ``print-file`` job's is for the approved version
    and is checked at once; a design run's waits for its version to be approved."""
    receipt = record.order_receipt
    order = OrderStore(workspace).require_custom(receipt)
    if record.job == "session" and transitions.blocked_on(order) == "print_file":
        supply_print_file(workspace, receipt, image, at=at)
        return (
            workspace.order_dir(receipt) / layout.ORDER_PRINT_DIR / layout.ORDER_SUPPLIED_PRINT_FILE
        )
    version = _printed_version(record, order)
    path = save_supplied_print_file(workspace, receipt, image, version)
    note = f"The design agent supplied the print file for {version}."
    OrderStore(workspace).append(
        receipt, new_event(AppNote(run=record.id, note=note, problems=[*problems]), at)
    )
    if record.job == "print-file":
        recheck_supplied(workspace, receipt, at=at)
    return path


def _printed_version(record: RunRecord, order: CustomPart) -> str:
    if record.job == "print-file" and order.current_version is not None:
        return order.current_version
    if not order.versions:
        raise ConflictError(
            f"design run {record.id}: the order has no version for a print file to print"
        )
    return order.versions[-1].id


def run_ended(store: OrderStore, record: RunRecord, result: ThreadRun, at: datetime) -> None:
    """The ended ``record``'s order moves on as ``result`` says. A run that stopped to ask
    moves nothing: it waits on the seller in its thread. A run whose order has moved on since
    (cancelled, or its proof already chosen) moves nothing either."""
    if record.job in ("classify", "print-file") or result.outcome in ("asking", "cancelled"):
        # A classify run left from before reading turns moves nothing: the reading job reads
        # its messages. The order stays blocked on its print file until a supplied one passes.
        return
    if result.outcome == "completed":
        _completed(store, record, result, at)
    elif result.outcome == "not_running":
        _block(store, record, "t3_not_running", result.error or "T3 Code isn't running.", at)
    else:
        # Left in its step, the order would get a new run at every tick: a failed or timed-out
        # run waits for the seller's Retry now instead (ADR-0065 retries only T3 being down).
        _block(store, record, "run_failed", result.error or "The design run failed.", at)


def _completed(store: OrderStore, record: RunRecord, result: ThreadRun, at: datetime) -> None:
    receipt = record.order_receipt
    if record.job == "photo-check":
        _photo_checked(store, record, result, at)
    elif not record.versions:
        _block(store, record, "run_failed", NO_VERSIONS, at)
    elif transitions.allows(store.require_custom(receipt), "run_finished"):
        transitions.run_finished(store, receipt, at=at, current=record.versions[0])


def _photo_checked(store: OrderStore, record: RunRecord, result: ThreadRun, at: datetime) -> None:
    """What ``design photo-crop`` saved wins over the output's copy. A photo the check passed
    needs its crop: the generate run works from it."""
    receipt = record.order_receipt
    problem = record.photo_problem or output_text(result.output, "photo_problem")
    crop = store.workspace.order_dir(receipt) / layout.ORDER_PHOTO_DIR / layout.ORDER_CROP_FILE
    if problem is None and not (record.crop_saved and crop.is_file()):
        _block(store, record, "run_failed", NO_CROP, at)
    elif _still_in_step(store, record):
        transitions.photo_checked(store, receipt, problem=problem, at=at)


def _block(
    store: OrderStore, record: RunRecord, cause: BlockCause, detail: str, at: datetime
) -> None:
    if _still_in_step(store, record):
        transitions.blocked(store, record.order_receipt, cause=cause, detail=detail, at=at)


def _still_in_step(store: OrderStore, record: RunRecord) -> bool:
    order = store.require_custom(record.order_receipt)
    if transitions.in_run_step(order, record.job):
        return True
    logger.info("design run %s ended after its order moved on to %s", record.id, order.status)
    return False
