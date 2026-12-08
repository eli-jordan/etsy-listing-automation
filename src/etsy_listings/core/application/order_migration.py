"""``etsy-listings migrate orders``: the one-off move of ``orders/`` and ``conversations/`` under
``.state/`` (``records_move``), then of each ``follow-ups/<receipt>.json`` into its order, and of
each schema-1 custom ``order.json`` into its order's custom part (ADR-0070).

Old records are read as raw JSON. The run's ``.state/migrations/orders-<UTC time>/`` lists
the folders' renames and holds a copy of every file it rewrites; the order is written before
the follow-up file is removed, so a run cut short loses nothing and the next run finishes it.
A receipt whose files don't convert is left as it is, with the reason, and the app keeps
refusing to start."""

from __future__ import annotations

import json
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Final, cast

from pydantic import ValidationError

from etsy_listings.core.application import conversation_migration, records_move
from etsy_listings.core.application.conversation_migration import (
    copy_into,
    follow_up_file,
    follow_up_files,
    follow_ups_dir,
    migration_folder,
)
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.follow_ups.model import FollowUp
from etsy_listings.core.follow_ups.tracking import carrier_tracking_url
from etsy_listings.core.orders.model import FollowUpPart, Order, Parcel, ReceiptFields
from etsy_listings.core.orders.runs import AgentThread, order_thread, save_order_thread
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

COMMAND: Final = "etsy-listings migrate orders"
_OLD_ORDER_SCHEMA: Final = 1
_FROM_CUSTOM: Final = (
    "ordered_at",
    "buyer_first_name",
    "ship_by",
    "printify_order_id",
    "printify_order_label",
)
"""The fields a custom order alone had of the order's own (plan P2); the follow-up's win when
there is one, since it took them from the same receipt and kept them current."""
_TRACKING: Final = "tracking"
"""A custom order's pushed numbers, which become the order's parcels with ``pushed_at``."""

_Raw = dict[str, object]


class UnmigratedOrdersError(RefusedError):
    def __init__(self, root: Path) -> None:
        super().__init__(
            f"{root} keeps follow-ups beside its orders, or orders and conversations at its top "
            "level, as an older version of the app did. "
            f"Stop the app and run `{COMMAND} --root {root}` first; --dry-run shows what it "
            "changes."
        )


class ConversationsFirstError(RefusedError):
    def __init__(self, root: Path) -> None:
        super().__init__(
            f"{root} still keeps buyer conversations in its order logs and follow-ups. Run "
            f"`{conversation_migration.COMMAND} --root {root}` first, then this again."
        )


def refuse_unmigrated(workspace: Workspace) -> None:
    """The app reads orders and their follow-ups only from ``.state/orders/``, so a workspace
    that still has follow-up files or top-level ``orders/`` or ``conversations/`` would show
    those orders without them, and a schema-1 order not at all."""
    if pending(workspace) or records_move.pending(workspace):
        raise UnmigratedOrdersError(workspace.root)


def pending(workspace: Workspace) -> list[int]:
    """The receipts with a follow-up file or a schema-1 ``order.json``."""
    old_orders = {r for r in workspace.order_receipts() if _old_order(workspace, r)}
    return sorted(old_orders | set(follow_up_files(workspace)))


@dataclass
class Summary:
    receipts: list[int] = field(default_factory=list)
    """The receipts migrated."""
    kept: list[str] = field(default_factory=list)
    """Files that don't convert, left as they are, each with its reason."""
    changed: list[str] = field(default_factory=list)
    """Workspace-relative ``order.json`` files rewritten."""
    created: list[str] = field(default_factory=list)
    """Workspace-relative ``order.json`` files made for a regular order."""
    removed: list[str] = field(default_factory=list)
    """Workspace-relative follow-up files moved into their orders."""
    moved: list[tuple[str, str]] = field(default_factory=list)
    """Workspace-relative files and folders renamed under ``.state/``, each with its new
    name."""
    backup: Path | None = None


def migrate(workspace: Workspace, *, dry_run: bool, now: datetime) -> Summary:
    """The move under ``.state/``, then every receipt that needs it; ``dry_run`` works it all
    out and writes nothing. Refused while the conversations migration is still due, since it
    reads the follow-up files this removes, and when the move would clash."""
    moving = records_move.plan(workspace)
    kept = records_move.where_kept(workspace)
    if conversation_migration.pending(kept):
        raise ConversationsFirstError(workspace.root)
    summary = Summary(moved=records_move.moved(workspace, moving))
    if dry_run:
        plans = _plans(kept, summary)
    else:
        folder = None
        if moving:
            folder = migration_folder(workspace, "orders", now)
            records_move.apply(workspace, moving, folder)
        plans = _plans(workspace, summary)
        if plans:
            folder = folder or migration_folder(workspace, "orders", now)
            _write(workspace, plans, folder)
        summary.backup = folder
    for plan in plans:
        _count(summary, workspace, plan)
    return summary


# ---------------------------------------------------------------------------
# Reading the old records


class _UnconvertibleError(Exception):
    def __init__(self, workspace: Workspace, path: Path, reason: str) -> None:
        super().__init__(f"{path.relative_to(workspace.root).as_posix()}: {reason}")


def _read(workspace: Workspace, path: Path) -> _Raw | None:
    try:
        raw = json.loads(read_bytes_retrying(path))
    except FileNotFoundError:
        return None
    except (OSError, ValueError) as exc:
        raise _UnconvertibleError(workspace, path, f"doesn't read: {exc}") from exc
    if not isinstance(raw, dict):
        raise _UnconvertibleError(workspace, path, "isn't a JSON object")
    return cast(_Raw, raw)


def _old_order(workspace: Workspace, receipt: int) -> bool:
    try:
        raw = _read(workspace, workspace.order_file(receipt))
    except _UnconvertibleError:
        return False
    return raw is not None and raw.get("schema") == _OLD_ORDER_SCHEMA


# ---------------------------------------------------------------------------
# Planning: what one receipt's order becomes


def _plans(workspace: Workspace, summary: Summary) -> list[_Plan]:
    plans: list[_Plan] = []
    for receipt in pending(workspace):
        try:
            plans.append(_plan(workspace, receipt))
        except _UnconvertibleError as kept:
            summary.kept.append(str(kept))
    return plans


@dataclass(frozen=True)
class _Plan:
    receipt: int
    order: Order
    order_existed: bool
    follow_up_existed: bool
    thread: AgentThread | None = None
    """The follow-up's reading thread, which becomes the order's one thread when it has
    none (ADR-0070, *One way to read a buyer's reply*)."""


def _plan(workspace: Workspace, receipt: int) -> _Plan:
    order_path = workspace.order_file(receipt)
    follow_up_path = follow_up_file(workspace, receipt)
    raw_order = _read(workspace, order_path)
    raw_follow_up = _read(workspace, follow_up_path)
    merged = _start(workspace, receipt, raw_order, order_path)
    thread = None
    if raw_follow_up is not None:
        thread = _reading_thread(raw_follow_up)
        raw_follow_up = {k: v for k, v in raw_follow_up.items() if k != "thread"}
        merged = _with_follow_up(workspace, merged, raw_follow_up, follow_up_path)
    try:
        order = Order.model_validate(_with_tracking(merged))
    except ValidationError as exc:
        blamed = order_path if raw_order is not None else follow_up_path
        raise _UnconvertibleError(workspace, blamed, f"doesn't convert: {exc}") from exc
    return _Plan(receipt, order, raw_order is not None, raw_follow_up is not None, thread)


def _reading_thread(raw: _Raw) -> AgentThread | None:
    thread = raw.get("thread")
    if not isinstance(thread, dict) or not thread.get("thread_id"):
        return None
    return AgentThread(thread_id=str(thread["thread_id"]), link=thread.get("link"))


def _start(workspace: Workspace, receipt: int, raw: _Raw | None, path: Path) -> _Raw:
    """The order before its follow-up is merged in: a schema-1 custom order becomes the
    custom part of a new order; a schema-2 one (a run cut short) is taken as it is."""
    if raw is None:
        return {"schema": Order.model_fields["schema_version"].default, "receipt": receipt}
    if raw.get("schema") == _OLD_ORDER_SCHEMA:
        lifted = {"schema", "receipt", _TRACKING, *_FROM_CUSTOM}
        own = {k: raw[k] for k in _FROM_CUSTOM if k in raw}
        return {
            "schema": Order.model_fields["schema_version"].default,
            "receipt": receipt,
            **own,
            _TRACKING: raw.get(_TRACKING) or [],
            "custom": {k: v for k, v in raw.items() if k not in lifted},
        }
    if raw.get("schema") == Order.model_fields["schema_version"].default:
        return {**raw, _TRACKING: _pushed_parcels(raw)}
    raise _UnconvertibleError(workspace, path, f"has schema {raw.get('schema')!r}")


def _pushed_parcels(raw: _Raw) -> list[_Raw]:
    """A run cut short wrote the order's pushed parcels already; the follow-up merged in again
    must not lose their ``pushed_at``."""
    parcels = raw.get("parcels")
    if not isinstance(parcels, list):
        return []
    return [
        {"number": p.get("number"), "carrier": p.get("carrier"), "at": p.get("pushed_at")}
        for p in cast(list[_Raw], parcels)
        if isinstance(p, dict) and p.get("pushed_at")
    ]


def _with_tracking(merged: _Raw) -> _Raw:
    """The custom order's pushed numbers merged into the order's parcels: a number the
    follow-up already has gains its ``pushed_at``; one it lacks is added."""
    order = {k: v for k, v in merged.items() if k != _TRACKING}
    tracking = merged.get(_TRACKING)
    if not isinstance(tracking, list) or not tracking:
        return order
    parcels = [Parcel.model_validate(p) for p in cast(list[object], order.get("parcels") or [])]
    for pushed in tracking:
        parcels = _with_pushed(parcels, cast(_Raw, pushed))
    return {**order, "parcels": [p.model_dump(mode="json") for p in parcels]}


def _with_pushed(parcels: list[Parcel], pushed: _Raw) -> list[Parcel]:
    number, carrier = str(pushed.get("number") or ""), str(pushed.get("carrier") or "")
    at = pushed.get("at")
    known = next((p for p in parcels if p.number == number), None)
    if known is None:
        url = carrier_tracking_url(carrier, number)
        new = Parcel.model_validate(
            {"number": number, "carrier": carrier, "url": url, "pushed_at": at}
        )
        return [*parcels, new]
    merged = Parcel.model_validate(
        {**known.model_dump(), "carrier": known.carrier or carrier, "pushed_at": at}
    )
    return [merged if p.number == number else p for p in parcels]


def _with_follow_up(workspace: Workspace, merged: _Raw, raw: _Raw, path: Path) -> _Raw:
    try:
        follow_up = FollowUp.model_validate(raw)
    except ValidationError as exc:
        raise _UnconvertibleError(workspace, path, f"doesn't convert: {exc}") from exc
    # A follow-up file never had Printify's ids: the custom order's stand.
    from_follow_up = set(ReceiptFields.model_fields) - {"printify_order_id", "printify_order_label"}
    shared = follow_up.model_dump(mode="json", include=from_follow_up)
    part = follow_up.model_dump(mode="json", include=set(FollowUpPart.model_fields))
    return {**merged, **shared, "follow_up": part}


# ---------------------------------------------------------------------------
# Writing


def _changed_files(workspace: Workspace, plan: _Plan) -> Iterator[Path]:
    if plan.order_existed:
        yield workspace.order_file(plan.receipt)
    if (events := workspace.order_events_file(plan.receipt)).is_file():
        yield events
    if plan.follow_up_existed:
        yield follow_up_file(workspace, plan.receipt)


def _write(workspace: Workspace, plans: list[_Plan], folder: Path) -> None:
    """Copies every file the plans change into ``folder``, then writes each."""
    copy_into(
        workspace, folder, (path for plan in plans for path in _changed_files(workspace, plan))
    )
    for plan in plans:
        _apply(workspace, plan)
    _remove_empty(follow_ups_dir(workspace))


def _apply(workspace: Workspace, plan: _Plan) -> None:
    """Under the order's lock, which the follow-up shares: the facts its fields hold into its
    log (each once, dated as the fields say: ADR-0070, *Consequences*), the order, then the
    follow-up file it now holds."""
    store = OrderStore(workspace)
    with store.lock(plan.receipt):
        path = workspace.order_file(plan.receipt)
        path.parent.mkdir(parents=True, exist_ok=True)
        store.log_facts(plan.order)
        write_json_atomic(path, plan.order.model_dump(mode="json", by_alias=True))
        if plan.thread is not None and order_thread(workspace, plan.receipt) is None:
            save_order_thread(workspace, plan.receipt, plan.thread)
        follow_up_file(workspace, plan.receipt).unlink(missing_ok=True)


def _remove_empty(folder: Path) -> None:
    if folder.is_dir() and not any(folder.iterdir()):
        folder.rmdir()


def _count(summary: Summary, workspace: Workspace, plan: _Plan) -> None:
    summary.receipts.append(plan.receipt)
    root = workspace.root
    order = workspace.order_file(plan.receipt).relative_to(root).as_posix()
    (summary.changed if plan.order_existed else summary.created).append(order)
    if plan.follow_up_existed:
        summary.removed.append(follow_up_file(workspace, plan.receipt).relative_to(root).as_posix())


def migration_copies(workspace: Workspace, receipt: int) -> list[tuple[Path, Path]]:
    """Each copy the conversations and orders migrations kept of this receipt's files
    (ADR-0069, ADR-0070), with the file it copied."""
    originals = (
        workspace.order_file(receipt),
        workspace.order_events_file(receipt),
        follow_up_file(workspace, receipt),
        workspace.conversation_file(receipt),
    )
    migrations = workspace.migrations_dir()
    folders = sorted([*migrations.glob("conversations-*"), *migrations.glob("orders-*")])
    return [
        (source, copy)
        for source in originals
        for folder in folders
        if (copy := folder / records_move.record_name(workspace, source)).is_file()
        and copy.resolve().is_relative_to(migrations)
    ]
