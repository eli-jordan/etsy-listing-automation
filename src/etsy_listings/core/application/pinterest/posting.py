"""Posting a pin week by bulk CSV (technical design, *Posting*, *Notifications*, *Timed jobs*;
ADR-0079; plan, PR 9): the ``pinterest_turns`` job's post and verify turns, ``scheduled →
posted``, the missed pins, the Sunday reminder, and the agent's ``week uploaded`` and ``week
verified``. CSV only until the API arrives, rewritten then rather than abstracted now (the
seller's call, 2026-12-21).

A post or verify turn that fails, or that T3 Code won't take, sets the week's ``needs_you``:
the page shows its reason with Try again, and the job tries again by itself after
:data:`RETRY_AFTER`."""

from __future__ import annotations

import json
import logging
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Final, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.application.pinterest.config import read_pinterest
from etsy_listings.core.application.pinterest.weeks import (
    POSTING_TURNS,
    SKILL,
    WEEK_LOCK,
    AgentAnswer,
    FieldError,
    PinMissingError,
    PinterestPushes,
    existing_week,
    failed_turn,
    host_words,
    pin_path,
    run_folder,
    sending_upload,
)
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.config.pinterest import PinterestSettings
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.pinterest.bulk_csv import bulk_csv, pages_path
from etsy_listings.core.pinterest.model import (
    Board,
    Pin,
    PinWeek,
    Turn,
    TurnKind,
    Upload,
    moved,
)
from etsy_listings.core.pinterest.slots import EASTERN
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.workspace.workspace import Workspace

_log = logging.getLogger(__name__)

LEAD: Final = timedelta(hours=3)
"""Pinterest can take about 2 hours to process a bulk CSV (spikes, S3), so a pin goes in an
upload only while its slot is more than 3 hours away."""
VERIFY_BACKOFF: Final = (
    timedelta(seconds=20),
    timedelta(minutes=1),
    timedelta(minutes=10),
    timedelta(minutes=30),
    timedelta(hours=1),
    timedelta(hours=2),
)
"""The wait before each check after an upload. Pinterest often makes the pins within a minute,
but a CSV can take about 2 hours, so the checks back off to 3 h 41 min in all; a pin still
missing at the last one failed. The turns job runs each minute, so no wait is shorter than that
in practice. The seller's choice, 2026-12-21."""
DEBOUNCE: Final = timedelta(minutes=10)
"""A run of approvals goes in one upload: the post turn waits this long after the last."""
RETRY_AFTER: Final = timedelta(minutes=30)
"""How long a failed post or verify turn waits before the job tries it again by itself, so an
agent facing a signed-out Chrome isn't sent a turn every minute. Try again skips the wait."""
_POSTING: Final = ("ready", "running")
_TOO_LATE: Final = (
    "Less than 3 hours before its time: too late for Pinterest to schedule it from a CSV"
)
_NOT_APPROVED: Final = "Its time passed before it was approved"
_NOT_FOUND: Final = "The check after the upload didn't find it among the scheduled pins"
_DIDNT_POST: Final = "A Pinterest pin didn't post"
_NEEDS_YOU: Final = "Pinterest posting needs you"
_LATE: Final = "The agent didn't finish posting in time. Check Chrome and T3 Code, then Try again."


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Uploaded(_Model):
    pins: tuple[str, ...]
    """The pins the agent uploaded: all of the post turn's, or the ones it could."""


class SeenPin(_Model):
    id: str
    status: Literal["scheduled", "missing", "failed"]
    """``missing``: not among the scheduled pins yet, so a later check looks again."""
    pinterest_id: str | None = None
    error: str | None = None
    """Why it failed, in the seller's words: Pinterest's message when it gave one."""


class SeenBoard(_Model):
    name: str
    url: str | None = None


class Verified(_Model):
    """What the verify turn found on the account's scheduled pins."""

    pins: tuple[SeenPin, ...]
    boards: tuple[SeenBoard, ...] = ()
    """The account's boards as the agent saw them, so a board the CSV made is recorded."""


class PinNotFailedError(RefusedError):
    pass


@dataclass(frozen=True)
class Sending:
    """What sending a turn needs besides the week."""

    store: PinterestStore
    t3: T3Client
    pushes: PinterestPushes
    settings: PinterestSettings


# ---------------------------------------------------------------------------
# The job


def run_turns(
    workspace: Workspace, t3: T3Client, pushes: PinterestPushes, *, now: datetime
) -> None:
    """Every posting week's minute: its pins' times, its overdue turn, then its next turn and
    the reminder."""
    store = PinterestStore(workspace)
    settings = read_pinterest(workspace).model
    for stored in store.weeks():
        if stored.status not in _POSTING:
            continue
        with WEEK_LOCK:
            week = _advanced(store, stored, now)
            overdue = _overdue(store, week, now)
        if overdue is not None:
            week = overdue
            pushes.send(workspace, _NEEDS_YOU, _LATE, now=now)
        if _may_send(week, now):
            _send_turn(workspace, Sending(store, t3, pushes, settings), week, now=now)
        _remind(workspace, store, pushes, week, now=now)


def _advanced(store: PinterestStore, week: PinWeek, now: datetime) -> PinWeek:
    """Pins whose time came: scheduled ones posted, unapproved ones missed, approved ones too
    late for an upload missed with the reason. Then the week's own status."""
    sending = sending_upload(week)
    in_flight = set() if sending is None else set(sending.pin_ids)
    pins = store.pins(week.id)
    for pin in pins:
        if pin.slot_at is None:
            continue
        changed = _timed(pin, now, in_flight)
        if changed is not pin:
            store.put_pin(changed)
    status = _week_status(week, store.pins(week.id), now)
    if status != week.status:
        week = week.model_copy(update={"status": status})
        store.put_week(week)
    return week


def _timed(pin: Pin, now: datetime, in_flight: set[str]) -> Pin:
    assert pin.slot_at is not None
    if pin.status == "scheduled" and now >= pin.slot_at:
        return moved(pin, "posted")
    if pin.status == "pending" and now >= pin.slot_at:
        return moved(pin, "dropped").model_copy(update={"error": _NOT_APPROVED})
    if pin.status == "approved" and pin.slot_at - now < LEAD and pin.id not in in_flight:
        return moved(pin, "dropped").model_copy(update={"error": _TOO_LATE})
    return pin


def _week_status(week: PinWeek, pins: Sequence[Pin], now: datetime) -> str:
    """Running from its Monday, US Eastern; done once every slot has passed and no pin waits
    for the check."""
    monday = datetime.combine(week.id, time(), tzinfo=EASTERN)
    if week.status == "ready" and now >= monday:
        return "running"
    passed = all(now >= slot for slot in week.slots)
    if week.status == "running" and passed and not any(p.status == "uploading" for p in pins):
        return "done"
    return week.status


def _overdue(store: PinterestStore, week: PinWeek, now: datetime) -> PinWeek | None:
    """A post or verify turn past its deadline ends as a failed turn would."""
    turn = week.turn
    if turn is None or turn.kind not in POSTING_TURNS:
        return None
    if turn.deadline is None or now < turn.deadline:
        return None
    failed = failed_turn(week, _LATE, now)
    store.put_week(failed)
    return failed


def _may_send(week: PinWeek, now: datetime) -> bool:
    if week.thread_id is None or week.turn is not None:
        return False
    return week.needs_you is None or now >= week.needs_you.at + RETRY_AFTER


def _to_verify(week: PinWeek, now: datetime) -> Upload | None:
    return next(
        (
            u
            for u in week.uploads
            if u.verify_due is not None and u.verified_at is None and now >= u.verify_due
        ),
        None,
    )


def _postable(pins: Sequence[Pin], now: datetime) -> list[Pin] | None:
    """The approved pins to upload once the last approval is 10 minutes old, else ``None``."""
    ready = [
        p
        for p in pins
        if p.status == "approved" and p.slot_at is not None and p.slot_at - now >= LEAD
    ]
    if not ready:
        return None
    last = max((p.approved_at for p in ready if p.approved_at is not None), default=None)
    return ready if last is None or now - last >= DEBOUNCE else None


def _send_turn(workspace: Workspace, sending: Sending, week: PinWeek, *, now: datetime) -> None:
    store, settings = sending.store, sending.settings
    with WEEK_LOCK:
        week = existing_week(store, week.id)
        if not _may_send(week, now):
            return
        upload = _to_verify(week, now)
        if upload is not None:
            kind: TurnKind = "verify"
            brief = _verify_brief(workspace, store, week, upload, settings)
            uploads = week.uploads
        else:
            pins = _postable(store.pins(week.id), now)
            if pins is None:
                return
            kind = "post"
            new, brief = _post_brief(workspace, sending, week, pins, now=now)
            uploads = (*week.uploads, new)
    assert week.thread_id is not None
    sent = sending.t3.send(week.thread_id, brief + host_words())
    with WEEK_LOCK:
        week = existing_week(store, week.id)
        if sent.outcome != "started":
            _log.warning("pin week %s: t3 didn't take the %s turn: %s", week.id, kind, sent.error)
            reason = f"T3 Code didn't take the {kind} turn: {sent.error or 'no answer'}"
            store.put_week(failed_turn(week, reason, now))
        else:
            deadline = now + timedelta(minutes=settings.agent.timeout_minutes)
            turn = Turn(kind=kind, sent_at=now, deadline=deadline)
            store.put_week(week.model_copy(update={"turn": turn, "uploads": uploads}))
    if sent.outcome != "started":
        sending.pushes.send(workspace, _NEEDS_YOU, f"T3 Code didn't take the {kind} turn", now=now)


def _post_brief(
    workspace: Workspace, sending: Sending, week: PinWeek, pins: Sequence[Pin], *, now: datetime
) -> tuple[Upload, str]:
    """Writes ``upload-<n>.csv`` and its media list ``upload-<n>.json``, and returns the upload
    and the post turn's brief."""
    run = run_folder(workspace, week.id)
    run.mkdir(parents=True, exist_ok=True)
    number = len(list(run.glob("upload-*.csv"))) + 1
    keywords = _keywords(sending.store, pins)
    posting = sending.settings.posting
    csv_file = run / f"upload-{number}.csv"
    csv_file.write_bytes(bulk_csv(pins, keywords, posting).encode("utf-8"))
    base = posting.pages_url.rstrip("/") + "/"
    media = [
        {"from": str(workspace.root / file), "to": pages_path(file, week.id), "url": ""}
        for pin in pins
        for file in (pin.media.file, pin.media.cover)
        if file is not None
    ]
    for item in media:
        item["url"] = base + item["to"]
    listing = {
        "week": week.id.isoformat(),
        "csv": str(csv_file),
        "pins": [pin.id for pin in pins],
        "pages_repo": posting.pages_repo,
        "pages_url": posting.pages_url,
        "pages_clone": posting.pages_clone,
        "media": media,
    }
    (run / f"upload-{number}.json").write_bytes(json.dumps(listing, indent=2).encode("utf-8"))
    day = week.id.isoformat()
    brief = (
        turn_head("post", week.id, run)
        + f"Upload: upload-{number}.csv ({len(pins)} pins), its media listed in "
        f"upload-{number}.json.\n"
        f"End this turn with `etsy-listings pinterest week uploaded --week {day} --pins "
        f"{','.join(p.id for p in pins)}` (the pins you uploaded), or with "
        f'`etsy-listings pinterest turn failed --week {day} --reason "..."` if you can\'t.\n'
    )
    relative = csv_file.relative_to(workspace.root).as_posix()
    return Upload(csv=relative, sent_at=now, pin_ids=tuple(p.id for p in pins)), brief


def _verify_brief(
    workspace: Workspace,
    store: PinterestStore,
    week: PinWeek,
    upload: Upload,
    settings: PinterestSettings,
) -> str:
    """Writes ``verify-<n>.json``, the uploaded pins to look for, and returns the brief."""
    run = run_folder(workspace, week.id)
    number = week.uploads.index(upload) + 1
    zone = ZoneInfo(settings.posting.account_time_zone)
    expected = [
        {
            "id": pin.id,
            "title": pin.title,
            "board": pin.board,
            "new_board": pin.new_board,
            "publish_date": pin.slot_at.astimezone(zone).replace(tzinfo=None).isoformat(),
        }
        for pin_id in upload.pin_ids
        if (pin := store.pin(pin_id)) is not None and pin.slot_at is not None
    ]
    check = {"week": week.id.isoformat(), "pins": expected}
    (run / f"verify-{number}.json").write_bytes(json.dumps(check, indent=2).encode("utf-8"))
    day = week.id.isoformat()
    report = run / f"verified-{number}.json"
    return (
        turn_head("verify", week.id, run)
        + f"Check: verify-{number}.json, the pins upload-{number}.csv "
        "sent.\n"
        # Said in the brief too: a thread that read the skill before it changed misses it.
        "A pin not among the scheduled pins yet is `missing`: the app checks again later. "
        "Use `failed` only with Pinterest's own reason.\n"
        f"Write what you find to {report}, then end this turn with `etsy-listings pinterest "
        f"week verified --week {day} --file {report}`, or with `etsy-listings pinterest turn "
        f'failed --week {day} --reason "..."` if you can\'t.\n'
    )


def turn_head(kind: TurnKind, week: date, run: object) -> str:
    return f"Use the {SKILL} skill.\nTurn: {kind}\nWeek: {week.isoformat()}\nRun folder: {run}\n"


def _keywords(store: PinterestStore, pins: Sequence[Pin]) -> dict[str, tuple[str, ...]]:
    found: dict[str, tuple[str, ...]] = {}
    for pin in pins:
        variant = next((v for v in store.seo(pin.listing_name) if v.id == pin.variant_id), None)
        if variant is not None:
            found[pin.id] = variant.keywords
    return found


def _remind(
    workspace: Workspace,
    store: PinterestStore,
    pushes: PinterestPushes,
    week: PinWeek,
    *,
    now: datetime,
) -> None:
    """Once, from Sunday 6 pm on the PC's clock until the week's Monday, while any pin still
    waits for review (spec, *Review*)."""
    sunday = datetime.combine(week.id - timedelta(days=1), time(18)).astimezone()
    monday = datetime.combine(week.id, time()).astimezone()
    if week.reminder_sent_at is not None or not sunday <= now < monday:
        return
    waiting = sum(p.status == "pending" for p in store.pins(week.id))
    if not waiting:
        return
    with WEEK_LOCK:
        store.put_week(existing_week(store, week.id).model_copy(update={"reminder_sent_at": now}))
    noun = "pin" if waiting == 1 else "pins"
    pushes.send(workspace, "Pinterest", f"{waiting} Pinterest {noun} still to review", now=now)


# ---------------------------------------------------------------------------
# The agent's answers


def week_uploaded(
    workspace: Workspace, week_id: date, uploaded: Uploaded, *, now: datetime
) -> AgentAnswer:
    """Ends a post turn: the pins the agent uploaded go to ``uploading`` and their variants are
    used; the first check is due shortly (``VERIFY_BACKOFF``). Pins of the turn left out stay
    approved for the next."""
    store = PinterestStore(workspace)
    with WEEK_LOCK:
        week = existing_week(store, week_id)
        upload = sending_upload(week)
        refusal = _upload_refusal(store, upload, uploaded.pins)
        if refusal is not None:
            return AgentAnswer(ok=False, errors=(FieldError(field="pins", message=refusal),))
        assert upload is not None
        for pin_id in uploaded.pins:
            pin = store.pin(pin_id)
            assert pin is not None
            store.put_pin(moved(pin, "uploading").model_copy(update={"error": None}))
            _use_variant(store, pin, now)
        done = upload.model_copy(
            update={
                "pin_ids": uploaded.pins,
                "uploaded_at": now,
                "verify_due": now + VERIFY_BACKOFF[0],
            }
        )
        update = {"uploads": (*week.uploads[:-1], done), "turn": None, "needs_you": None}
        store.put_week(week.model_copy(update=update))
    return AgentAnswer(ok=True)


def _upload_refusal(
    store: PinterestStore, upload: Upload | None, pins: Sequence[str]
) -> str | None:
    if upload is None:
        return "no upload is waiting: the app sends a post turn first"
    if not pins:
        return "name the pins you uploaded"
    strays = [p for p in pins if p not in upload.pin_ids]
    if strays:
        return f"the post turn didn't send {', '.join(strays)}: it sent {', '.join(upload.pin_ids)}"
    gone = [p for p in pins if (pin := store.pin(p)) is None or pin.status != "approved"]
    if gone:
        return f"{', '.join(gone)} isn't approved any more"
    return None


def _use_variant(store: PinterestStore, pin: Pin, now: datetime) -> None:
    variants = store.seo(pin.listing_name)
    if not any(v.id == pin.variant_id and v.used_at is None for v in variants):
        return
    marked = tuple(
        v.model_copy(update={"used_at": now}) if v.id == pin.variant_id else v for v in variants
    )
    store.put_seo(pin.listing_name, marked)


def week_verified(
    workspace: Workspace,
    pushes: PinterestPushes,
    week_id: date,
    verified: Verified,
    *,
    now: datetime,
) -> AgentAnswer:
    """Ends a verify turn: each uploaded pin scheduled, or back to approved with its error and a
    push, so the next post turn tries it again; the boards seen recorded. A pin not on Pinterest
    yet stays uploading for the next check, until the last check fails it."""
    store = PinterestStore(workspace)
    with WEEK_LOCK:
        week = existing_week(store, week_id)
        upload = next((u for u in week.uploads if u.uploaded_at and u.verified_at is None), None)
        if upload is None:
            refusal = FieldError(field="pins", message="no upload is waiting for its check")
            return AgentAnswer(ok=False, errors=(refusal,))
        seen = {pin.id: pin for pin in verified.pins}
        strays = sorted(set(seen) - set(upload.pin_ids))
        if strays:
            message = f"the upload didn't send {', '.join(strays)}"
            return AgentAnswer(ok=False, errors=(FieldError(field="pins", message=message),))
        last = upload.checks + 1 >= len(VERIFY_BACKOFF)
        failed = _checked_pins(store, upload, seen, last=last)
        _record_boards(store, verified.boards, now)
        settle_new_boards(store, week_id)
        done = _checked_upload(store, upload, now)
        uploads = tuple(done if u == upload else u for u in week.uploads)
        store.put_week(
            week.model_copy(update={"uploads": uploads, "turn": None, "needs_you": None})
        )
    for pin in failed:
        pushes.send(
            workspace, _DIDNT_POST, f"{pin.title}: {pin.error}", now=now, path=pin_path(pin.id)
        )
    return AgentAnswer(ok=True)


def _checked_pins(
    store: PinterestStore, upload: Upload, seen: dict[str, SeenPin], *, last: bool
) -> list[Pin]:
    """Each uploaded pin as the check found it; those that failed, back to approved."""
    checked = [
        _checked(store, pin, seen.get(pin.id), last=last)
        for pin_id in upload.pin_ids
        if (pin := store.pin(pin_id)) is not None and pin.status == "uploading"
    ]
    return [pin for pin in checked if pin.status == "approved"]


def _checked_upload(store: PinterestStore, upload: Upload, now: datetime) -> Upload:
    """The upload after a check: the next check due while a pin is still missing, else done.
    The last check leaves none missing, so the backoff never runs out."""
    checks = upload.checks + 1
    waiting = any(
        (pin := store.pin(pin_id)) is not None and pin.status == "uploading"
        for pin_id in upload.pin_ids
    )
    if waiting:
        return upload.model_copy(
            update={"checks": checks, "verify_due": now + VERIFY_BACKOFF[checks]}
        )
    return upload.model_copy(update={"checks": checks, "verified_at": now})


def _checked(store: PinterestStore, pin: Pin, found: SeenPin | None, *, last: bool) -> Pin:
    if found is not None and found.status == "scheduled":
        return _scheduled(store, pin, found)
    error = _failure(found, last=last)
    if error is None:
        return pin  # not made yet: the next check looks again
    back = moved(pin, "approved").model_copy(update={"error": error})
    store.put_pin(back)
    return back


def _scheduled(store: PinterestStore, pin: Pin, found: SeenPin) -> Pin:
    update = {"pinterest_id": found.pinterest_id or pin.pinterest_id, "error": None}
    scheduled = moved(pin, "scheduled").model_copy(update=update)
    store.put_pin(scheduled)
    if pin.new_board:  # the CSV made the board
        store.put_board(Board(name=pin.board))
    return scheduled


def _failure(found: SeenPin | None, *, last: bool) -> str | None:
    """Why a pin the check didn't find scheduled failed; ``None`` while it may yet appear."""
    if found is not None and found.status == "failed":
        return found.error or "Pinterest didn't schedule it"
    return _NOT_FOUND if last else None


def _record_boards(store: PinterestStore, boards: Sequence[SeenBoard], now: datetime) -> None:
    known = {board.name: board for board in store.boards()}
    for seen in boards:
        held = known.get(seen.name, Board(name=seen.name))
        store.put_board(held.model_copy(update={"url": seen.url or held.url, "seen_at": now}))


def settle_new_boards(store: PinterestStore, week_id: date) -> None:
    """Pins proposing a board that exists now no longer propose it."""
    names = {board.name for board in store.boards()}
    for pin in store.pins(week_id):
        if pin.new_board and pin.board in names:
            store.put_pin(pin.model_copy(update={"new_board": False}))


# ---------------------------------------------------------------------------
# Try again


def retry_week(workspace: Workspace, week_id: date) -> PinWeek:
    """The posting-needs-you banner's Try again: the job sends the turn on its next run."""
    store = PinterestStore(workspace)
    with WEEK_LOCK:
        week = existing_week(store, week_id).model_copy(update={"needs_you": None})
        store.put_week(week)
    return week


def retry_pin(workspace: Workspace, pin_id: str) -> Pin:
    """A pin that didn't post: its error cleared, approved for the next post turn."""
    store = PinterestStore(workspace)
    with WEEK_LOCK:
        pin = store.pin(pin_id)
        if pin is None:
            raise PinMissingError(pin_id)
        if pin.status != "approved" or pin.error is None:
            raise PinNotFailedError(f"pin {pin_id} didn't fail to post")
        pin = pin.model_copy(update={"error": None})
        store.put_pin(pin)
    return pin
