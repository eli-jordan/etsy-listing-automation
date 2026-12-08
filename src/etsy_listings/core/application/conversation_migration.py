"""``etsy-listings migrate conversations``: the one-off move of each receipt's buyer conversation
out of its order log and its follow-up into ``conversations/<receipt>.jsonl`` (ADR-0069).

It runs on each record where it is: before ``migrate orders`` moves ``orders/`` and
``conversations/`` under ``.state/``, at the workspace's top level.

Old records are read as raw JSON, so no current model has to read the shapes they had. Every file
a run changes is first copied under ``.state/migrations/conversations-<UTC time>/``; the
conversation is written before the log and the follow-up are rewritten, so a run cut short
loses nothing and the next run finishes it."""

from __future__ import annotations

import json
import logging
import shutil
import tempfile
from collections.abc import Callable, Iterable, Iterator, Sequence
from contextlib import ExitStack
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Final, cast

from pydantic import ValidationError

from etsy_listings.core.application import records_move
from etsy_listings.core.config.custom_designs import as_buyer_message_kind
from etsy_listings.core.config.follow_ups import FollowUpKind, as_follow_up_kind
from etsy_listings.core.conversations.conversation import Conversation, alike
from etsy_listings.core.conversations.model import (
    CHECKOUT_NOTE,
    ENTRY,
    CustomRead,
    Entry,
    FollowUpRead,
    Message,
    Sent,
    SentHow,
    aware,
)
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.follow_ups.model import SCHEMA as FOLLOW_UP_SCHEMA
from etsy_listings.core.follow_ups.model import FollowUp
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace import jsonl
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

OLD_FOLLOW_UPS_DIR: Final = "follow-ups"
"""Where a workspace kept before ADR-0070 held one ``<receipt>.json`` per order it followed up.
Only the migrations and the startup refusal look here: ``migrate orders`` moves each file into
its order."""

logger = logging.getLogger(__name__)

COMMAND: Final = "etsy-listings migrate conversations"
_MESSAGE_KINDS: Final = frozenset({"buyer_message", "seller_message"})
_READING_KEYS: Final = ("classified", "reclassified")
_OLD_FOLLOW_UP_SCHEMA: Final = 1
_SAME_TIME: Final = timedelta(minutes=1)
"""Etsy shows message times to the minute, so the same message read twice may differ by one."""

_Raw = dict[str, object]


class UnmigratedWorkspaceError(RefusedError):
    def __init__(self, root: Path) -> None:
        super().__init__(
            f"{root} keeps buyer conversations in its order logs and follow-ups, as an older "
            f"version of the app did. Stop the app and run `{COMMAND} --root {root}` first; "
            "--dry-run shows what it changes."
        )


def refuse_unmigrated(workspace: Workspace) -> None:
    """The app reads conversations only from ``.state/conversations/``, so a workspace that still
    keeps them in the old records would show orders without their messages."""
    if pending(workspace):
        raise UnmigratedWorkspaceError(workspace.root)


def pending(workspace: Workspace) -> list[int]:
    """The receipts whose order log or follow-up still holds conversation."""
    workspace = records_move.where_kept(workspace)
    return [
        r for r in _receipts(workspace) if _old_events(workspace, r) or _old_follow_up(workspace, r)
    ]


@dataclass
class Summary:
    receipts: list[int] = field(default_factory=list)
    """The receipts migrated."""
    entries: int = 0
    """Conversation entries written."""
    moved: int = 0
    """Order log lines moved out."""
    kept: list[str] = field(default_factory=list)
    """Old lines that don't convert, left in their log for a look."""
    changed: list[str] = field(default_factory=list)
    """Workspace-relative paths rewritten."""
    created: list[str] = field(default_factory=list)
    """Workspace-relative paths of new conversation files."""
    backup: Path | None = None


def migrate(workspace: Workspace, *, dry_run: bool, now: datetime) -> Summary:
    """Every receipt that needs it; ``dry_run`` works it all out and writes nothing."""
    workspace = records_move.where_kept(workspace)
    summary = Summary()
    plans = [_plan(workspace, r) for r in pending(workspace)]
    summary.kept = [line for plan in plans for line in plan.kept]
    plans = [p for p in plans if p.changes]
    if not plans:
        return summary
    if not dry_run:
        summary.backup = _back_up(workspace, plans, now)
    for plan in plans:
        if not dry_run:
            _apply(workspace, plan)
        _count(summary, workspace, plan)
    return summary


# ---------------------------------------------------------------------------
# Detection


def _receipts(workspace: Workspace) -> list[int]:
    return sorted(set(workspace.order_receipts()) | set(follow_up_files(workspace)))


def follow_ups_dir(workspace: Workspace) -> Path:
    return workspace.root / OLD_FOLLOW_UPS_DIR


def follow_up_file(workspace: Workspace, receipt: int) -> Path:
    return follow_ups_dir(workspace) / f"{receipt}.json"


def follow_up_files(workspace: Workspace) -> list[int]:
    """The receipts with a ``follow-ups/<receipt>.json``, which only a workspace kept before
    ADR-0070 has: ``etsy-listings migrate orders`` moves each into its order."""
    parent = follow_ups_dir(workspace)
    if not parent.is_dir():
        return []
    return sorted(int(p.stem) for p in parent.glob("*.json") if p.is_file() and p.stem.isdigit())


def _raw_lines(path: Path) -> list[_Raw]:
    return [cast(_Raw, json.loads(line)) for line in jsonl.read_lines(path)]


def _moves(event: _Raw) -> bool:
    if event.get("kind") in _MESSAGE_KINDS:
        return True
    payload = event.get("payload")
    return (
        event.get("kind") == "app"
        and isinstance(payload, dict)
        and any(key in payload for key in _READING_KEYS)
    )


def _old_events(workspace: Workspace, receipt: int) -> bool:
    return any(_moves(e) for e in _raw_lines(workspace.order_events_file(receipt)))


def _read_follow_up(workspace: Workspace, receipt: int) -> _Raw | None:
    try:
        raw = json.loads(read_bytes_retrying(follow_up_file(workspace, receipt)))
    except FileNotFoundError:
        return None
    return cast(_Raw, raw) if isinstance(raw, dict) else None


def _old_follow_up(workspace: Workspace, receipt: int) -> bool:
    raw = _read_follow_up(workspace, receipt)
    return raw is not None and raw.get("schema") == _OLD_FOLLOW_UP_SCHEMA


# ---------------------------------------------------------------------------
# Planning: what one receipt's files become


@dataclass
class _Plan:
    receipt: int
    conversation: list[Entry]
    """The whole conversation as it will be: what was there, then what the old records add."""
    added: int
    events: list[_Raw] | None
    """The order log without its moved lines; ``None`` when it doesn't change."""
    moved: int
    kept: list[str]
    follow_up: FollowUp | None
    """The follow-up in the current schema; ``None`` when it doesn't change."""
    conversation_existed: bool

    @property
    def changes(self) -> bool:
        return self.added > 0 or self.events is not None or self.follow_up is not None


def _plan(workspace: Workspace, receipt: int) -> _Plan:
    existing = ConversationStore(workspace).load(receipt)
    builder = _Builder(list(existing.entries))
    events = _raw_lines(workspace.order_events_file(receipt))
    kept_events, moved, kept = builder.take_log(events)
    raw = _read_follow_up(workspace, receipt)
    follow_up = (
        builder.take_follow_up(raw) if raw and raw.get("schema") == _OLD_FOLLOW_UP_SCHEMA else None
    )
    return _Plan(
        receipt=receipt,
        conversation=builder.entries,
        added=len(builder.entries) - len(existing.entries),
        events=kept_events if moved else None,
        moved=moved,
        kept=[f"{_shown(workspace, workspace.order_events_file(receipt))}: {k}" for k in kept],
        follow_up=follow_up,
        conversation_existed=workspace.conversation_file(receipt).is_file(),
    )


class _Builder:
    """The conversation built from the old records, each message once."""

    def __init__(self, entries: list[Entry]) -> None:
        self.entries = entries
        self._by_event: dict[str, str] = {}
        """An order log line's id → the ``message_id`` its message got."""
        self._recorded = max((e.recorded_at for e in entries), default=None)

    @property
    def conversation(self) -> Conversation:
        return Conversation(self.entries)

    def add(self, entry: Entry) -> None:
        if not self._recorded_already(entry):
            self.entries.append(entry)

    def _recorded_already(self, entry: Entry) -> bool:
        conversation = self.conversation
        if isinstance(entry, Message):
            return conversation.message(entry.message_id) is not None
        if isinstance(entry, Sent):
            return any(_same_send(s, entry) for s in conversation.sends())
        return any(_same_read(e, entry) for e in conversation.entries)

    def when(self, at: datetime) -> datetime:
        """A recorded time that keeps the old log's order: never before the line before it."""
        at = aware(at)
        self._recorded = at if self._recorded is None else max(self._recorded, at)
        return self._recorded

    # The order log ------------------------------------------------------------

    def take_log(self, events: list[_Raw]) -> tuple[list[_Raw], int, list[str]]:
        kept_events: list[_Raw] = []
        moved = 0
        kept: list[str] = []
        for event in events:
            if not _moves(event):
                kept_events.append(event)
                continue
            try:
                self._take_event(event)
            except (ValidationError, ValueError, TypeError) as exc:
                kept_events.append(event)
                kept.append(f"line {event.get('id')}: {exc}")
                continue
            moved += 1
        return kept_events, moved, kept

    def _take_event(self, event: _Raw) -> None:
        payload = cast(_Raw, event.get("payload") or {})
        at = _time(event.get("at"))
        handlers: dict[str, Callable[[str, _Raw, datetime], None]] = {
            "buyer_message": self._buyer_message,
            "seller_message": self._seller_message,
        }
        handler = handlers.get(str(event.get("kind")))
        if handler is not None:
            handler(str(event.get("id")), payload, at)
        elif "classified" in payload:
            self._read(payload, at)
        else:
            self._reread(payload, at)

    def _buyer_message(self, event_id: str, payload: _Raw, at: datetime) -> None:
        at_checkout = bool(payload.get("at_checkout"))
        message_id = _text(payload.get("message_id")) or (
            CHECKOUT_NOTE if at_checkout else event_id
        )
        self._by_event[event_id] = message_id
        recorded = self.when(at)
        self.add(
            Message(
                message_id=message_id,
                sender="buyer",
                text=str(payload.get("text") or ""),
                attachments=[str(a) for a in _list(payload.get("attachments"))],
                at_checkout=at_checkout,
                at=at,
                recorded_at=recorded,
            )
        )
        if payload.get("classification") is not None:
            self.add(
                CustomRead.model_validate(
                    {
                        "at": at,
                        "recorded_at": recorded,
                        "messages": [message_id],
                        "by": "ai",
                        "value": payload["classification"],
                        "action": _text(payload.get("action")),
                    }
                )
            )

    def _seller_message(self, event_id: str, payload: _Raw, at: datetime) -> None:
        etsy_id = _text(payload.get("message_id"))
        message_id = etsy_id or event_id
        self._by_event[event_id] = message_id
        recorded = self.when(at)
        text = str(payload.get("text") or "")
        self.add(
            Message(message_id=message_id, sender="seller", text=text, at=at, recorded_at=recorded)
        )
        kind = as_buyer_message_kind(_text(payload.get("message")))
        proof = payload.get("proof")
        if kind is None and proof is None:
            return
        self.add(
            Sent(
                at=at,
                recorded_at=recorded,
                kind=kind,
                message_id=message_id,
                how="extension",
                proof=proof if isinstance(proof, int) else None,
                versions=[str(v) for v in _list(payload.get("versions"))],
            )
        )

    def _read(self, payload: _Raw, at: datetime) -> None:
        self.add(
            CustomRead.model_validate(
                {
                    "at": at,
                    "recorded_at": self.when(at),
                    "messages": [str(m) for m in _list(payload.get("classified"))],
                    "by": "ai",
                    "value": payload.get("classification"),
                    "summary": _text(payload.get("summary")),
                    "action": _text(payload.get("action")),
                    "change_notes": _text(payload.get("change_notes")),
                }
            )
        )

    def _reread(self, payload: _Raw, at: datetime) -> None:
        event_id = str(payload.get("reclassified"))
        self.add(
            CustomRead.model_validate(
                {
                    "at": at,
                    "recorded_at": self.when(at),
                    "messages": [self._by_event.get(event_id, event_id)],
                    "by": "seller",
                    "value": payload.get("classification"),
                    "previous": payload.get("previous"),
                    "note": _text(payload.get("note")),
                    "change_notes": _text(payload.get("change_notes")),
                }
            )
        )

    # The follow-up -------------------------------------------------------------

    def take_follow_up(self, raw: _Raw) -> FollowUp:
        messages = cast(dict[str, _Raw], raw.get("messages") or {})
        for kind, state in messages.items():
            self._follow_up_sent(as_follow_up_kind(kind), state)
        turns = [self._reply(r) for r in cast(list[_Raw], raw.get("replies") or [])]
        current = {k: v for k, v in raw.items() if k not in ("custom", "messages", "replies")}
        current["schema"] = FOLLOW_UP_SCHEMA
        current["messages"] = {
            kind: {k: v for k, v in state.items() if k != "text"}
            for kind, state in messages.items()
        }
        current["replies"] = turns
        return FollowUp.model_validate(current)

    def _follow_up_sent(self, kind: FollowUpKind | None, state: _Raw) -> None:
        sent_at = state.get("sent_at")
        if kind is None or sent_at is None:
            return
        at = _time(sent_at)
        if any(s.kind == kind and s.at == at for s in self.conversation.sends()):
            return
        text = _text(state.get("text"))
        etsy_id = _text(state.get("message_id")) or self._captured_as(text, at)
        recorded = self.when(at)
        if etsy_id is not None and text is not None:
            self.add(
                Message(message_id=etsy_id, sender="seller", text=text, at=at, recorded_at=recorded)
            )
        how: SentHow = "extension" if state.get("message_id") else "marked"
        self.add(
            Sent(
                at=at,
                recorded_at=recorded,
                kind=kind,
                message_id=etsy_id,
                text=text if etsy_id is None else None,
                how=how,
            )
        )

    def _captured_as(self, text: str | None, at: datetime) -> str | None:
        """The seller message the order captured that a hand-marked send is, as the order page
        once matched them by their words."""
        if text is None:
            return None
        conversation = self.conversation
        claimed = {s.message_id for s in conversation.sends()}
        return next(
            (
                m.message_id
                for m in conversation.messages()
                if m.sender == "seller"
                and m.message_id not in claimed
                and alike(m.text, text)
                and m.at >= at - _SAME_TIME
            ),
            None,
        )

    def _reply(self, reply: _Raw) -> dict[str, object]:
        at = _time(reply.get("at"))
        text = str(reply.get("text") or "")
        message_id = str(reply["message_id"])
        recorded = self.when(at)
        self.add(
            Message(message_id=message_id, sender="buyer", text=text, at=at, recorded_at=recorded)
        )
        if reply.get("reading") is not None:
            read_at = _time(reply.get("sent_at") or reply.get("at"))
            self.add(
                FollowUpRead.model_validate(
                    {
                        "at": read_at,
                        "recorded_at": self.when(read_at),
                        "messages": [message_id],
                        "by": reply.get("read_by") or "ai",
                        "value": reply["reading"],
                        "note": _text(reply.get("note")),
                    }
                )
            )
        return {
            "message_id": message_id,
            "read_attempts": reply.get("read_attempts") or 0,
            "read_error": reply.get("read_error"),
            "sent_at": reply.get("sent_at"),
        }


def _same_send(a: Sent, b: Sent) -> bool:
    if a.message_id is not None or b.message_id is not None:
        return a.message_id == b.message_id
    return (a.kind, a.text, a.at) == (b.kind, b.text, b.at)


def _same_read(existing: Entry, entry: Entry) -> bool:
    keys = ("vocabulary", "messages", "value", "by", "at")
    if not isinstance(existing, CustomRead | FollowUpRead):
        return False
    return all(getattr(existing, k) == getattr(entry, k) for k in keys)


def _time(value: object) -> datetime:
    if isinstance(value, datetime):
        return aware(value)
    return aware(datetime.fromisoformat(str(value)))


def _text(value: object) -> str | None:
    return value if isinstance(value, str) and value else None


def _list(value: object) -> Sequence[object]:
    return value if isinstance(value, list) else []


# ---------------------------------------------------------------------------
# Writing


def _changed_files(workspace: Workspace, plan: _Plan) -> Iterator[Path]:
    if plan.added and plan.conversation_existed:
        yield workspace.conversation_file(plan.receipt)
    if plan.events is not None:
        yield workspace.order_events_file(plan.receipt)
    if plan.follow_up is not None:
        yield follow_up_file(workspace, plan.receipt)


def _back_up(workspace: Workspace, plans: list[_Plan], now: datetime) -> Path:
    paths = [path for plan in plans for path in _changed_files(workspace, plan)]
    return copy_before_change(workspace, "conversations", paths, now)


def copy_before_change(
    workspace: Workspace, name: str, paths: Iterable[Path], now: datetime
) -> Path:
    """Copies ``paths`` into a new :func:`migration_folder`; the folder."""
    folder = migration_folder(workspace, name, now)
    copy_into(workspace, folder, paths)
    return folder


def migration_folder(workspace: Workspace, name: str, now: datetime) -> Path:
    """A new ``.state/migrations/<name>-<UTC time>/``, or a fresh one beside it when one of
    that name exists."""
    folder = workspace.migrations_dir() / f"{name}-{now.astimezone(UTC):%Y%m%dT%H%M%SZ}"
    try:
        folder.mkdir(parents=True)
    except FileExistsError:
        folder = Path(tempfile.mkdtemp(prefix=f"{folder.name}-", dir=folder.parent))
    return folder


def copy_into(workspace: Workspace, folder: Path, paths: Iterable[Path]) -> None:
    """Copies ``paths`` into ``folder`` under their :func:`records_move.record_name`, so an
    order's file copied before the move and one copied after share a name."""
    for path in paths:
        target = folder / records_move.record_name(workspace, path)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, target)


def _apply(workspace: Workspace, plan: _Plan) -> None:
    """Under the locks the app takes, in its order: the order's (the follow-up's too, since
    ADR-0070), then the conversation's."""
    receipt = plan.receipt
    with ExitStack() as held:
        held.enter_context(OrderStore(workspace).lock(receipt))
        held.enter_context(ConversationStore(workspace).lock(receipt))
        if plan.added:
            jsonl.replace_lines(
                workspace.conversation_file(receipt),
                (ENTRY.dump_json(e, by_alias=True) for e in plan.conversation),
            )
        if plan.events is not None:
            jsonl.replace_lines(
                workspace.order_events_file(receipt),
                (
                    json.dumps(e, ensure_ascii=False, separators=(",", ":")).encode()
                    for e in plan.events
                ),
            )
        if plan.follow_up is not None:
            write_json_atomic(
                follow_up_file(workspace, receipt),
                plan.follow_up.model_dump(mode="json", by_alias=True),
            )


def _shown(workspace: Workspace, path: Path) -> str:
    return path.relative_to(workspace.root).as_posix()


def _count(summary: Summary, workspace: Workspace, plan: _Plan) -> None:
    summary.receipts.append(plan.receipt)
    summary.entries += plan.added
    summary.moved += plan.moved
    root = workspace.root
    summary.changed += [p.relative_to(root).as_posix() for p in _changed_files(workspace, plan)]
    if plan.added and not plan.conversation_existed:
        summary.created.append(
            workspace.conversation_file(plan.receipt).relative_to(root).as_posix()
        )
