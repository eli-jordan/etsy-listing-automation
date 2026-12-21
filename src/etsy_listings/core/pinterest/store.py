"""Pin weeks, pins, boards and SEO variants in ``state.db`` (technical design, *Data model*;
ADR-0078): key columns for the queries, each record whole in ``payload_json``."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date, datetime
from typing import Final

from pydantic import TypeAdapter

from etsy_listings.core.pinterest.model import Board, Pin, PinStatus, PinWeek, SeoVariant
from etsy_listings.core.workspace.sqlite import state_db
from etsy_listings.core.workspace.workspace import Workspace

PINNED: Final[tuple[PinStatus, ...]] = ("scheduled", "posted")
"""The statuses that keep a listing from another pin for 4 weeks (spec, *Which listings get
pinned*)."""

_VARIANTS = TypeAdapter(tuple[SeoVariant, ...])


class PinterestStore:
    def __init__(self, workspace: Workspace) -> None:
        self._db = state_db(workspace)

    def put_week(self, week: PinWeek) -> None:
        with self._db.write() as conn:
            conn.execute(
                "INSERT INTO pinterest_weeks (id, status, thread_id, created_at, payload_json) "
                "VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET "
                "status = excluded.status, thread_id = excluded.thread_id, "
                "payload_json = excluded.payload_json",
                (
                    week.id.isoformat(),
                    week.status,
                    week.thread_id,
                    week.created_at.isoformat(),
                    week.model_dump_json(),
                ),
            )

    def delete_week(self, week_id: date) -> None:
        """The week and its pins: a build whose thread didn't start, so the next run retries."""
        with self._db.write() as conn:
            conn.execute("DELETE FROM pinterest_pins WHERE week_id = ?", (week_id.isoformat(),))
            conn.execute("DELETE FROM pinterest_weeks WHERE id = ?", (week_id.isoformat(),))

    def week(self, week_id: date) -> PinWeek | None:
        with self._db.read() as conn:
            row = conn.execute(
                "SELECT payload_json FROM pinterest_weeks WHERE id = ?", (week_id.isoformat(),)
            ).fetchone()
        return None if row is None else PinWeek.model_validate_json(str(row[0]))

    def weeks(self) -> list[PinWeek]:
        """Newest first."""
        with self._db.read() as conn:
            rows = conn.execute(
                "SELECT payload_json FROM pinterest_weeks ORDER BY id DESC"
            ).fetchall()
        return [PinWeek.model_validate_json(str(row[0])) for row in rows]

    def put_pin(self, pin: Pin) -> None:
        with self._db.write() as conn:
            conn.execute(
                "INSERT INTO pinterest_pins "
                "(id, week_id, slot_at, listing_name, status, payload_json) "
                "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET "
                "slot_at = excluded.slot_at, listing_name = excluded.listing_name, "
                "status = excluded.status, payload_json = excluded.payload_json",
                (
                    pin.id,
                    pin.week_id.isoformat(),
                    None if pin.slot_at is None else pin.slot_at.isoformat(),
                    pin.listing_name,
                    pin.status,
                    pin.model_dump_json(),
                ),
            )

    def pin(self, pin_id: str) -> Pin | None:
        with self._db.read() as conn:
            row = conn.execute(
                "SELECT payload_json FROM pinterest_pins WHERE id = ?", (pin_id,)
            ).fetchone()
        return None if row is None else Pin.model_validate_json(str(row[0]))

    def pins(self, week_id: date) -> list[Pin]:
        """In slot order, removed pins (no slot) last."""
        with self._db.read() as conn:
            rows = conn.execute(
                "SELECT payload_json FROM pinterest_pins WHERE week_id = ? "
                "ORDER BY slot_at IS NULL, slot_at, id",
                (week_id.isoformat(),),
            ).fetchall()
        return [Pin.model_validate_json(str(row[0])) for row in rows]

    def listing_pins(self, listing_name: str, statuses: Sequence[PinStatus]) -> list[Pin]:
        """The listing's pins at any of ``statuses``, in any week."""
        marks = ", ".join("?" for _ in statuses)
        with self._db.read() as conn:
            rows = conn.execute(
                "SELECT payload_json FROM pinterest_pins "
                f"WHERE listing_name = ? AND status IN ({marks}) ORDER BY id",
                (listing_name, *statuses),
            ).fetchall()
        return [Pin.model_validate_json(str(row[0])) for row in rows]

    def remaking(self) -> list[Pin]:
        """Every pin waiting for a remake's new AI scene, in any week."""
        with self._db.read() as conn:
            rows = conn.execute(
                "SELECT payload_json FROM pinterest_pins "
                "WHERE json_extract(payload_json, '$.remaking') IS NOT NULL ORDER BY id"
            ).fetchall()
        return [Pin.model_validate_json(str(row[0])) for row in rows]

    def last_pinned(self) -> dict[str, datetime]:
        """Each listing's latest scheduled or posted pin's slot."""
        marks = ", ".join("?" for _ in PINNED)
        with self._db.read() as conn:
            rows = conn.execute(
                "SELECT listing_name, payload_json FROM pinterest_pins "
                f"WHERE status IN ({marks}) AND slot_at IS NOT NULL",
                PINNED,
            ).fetchall()
        latest: dict[str, datetime] = {}
        for name, payload in rows:
            # Compared as datetimes, not as the column's text: slots carry their UTC offset,
            # which changes with daylight saving.
            slot = Pin.model_validate_json(str(payload)).slot_at
            assert slot is not None
            if str(name) not in latest or slot > latest[str(name)]:
                latest[str(name)] = slot
        return latest

    def put_board(self, board: Board) -> None:
        with self._db.write() as conn:
            conn.execute(
                "INSERT INTO pinterest_boards (name, payload_json) VALUES (?, ?) "
                "ON CONFLICT(name) DO UPDATE SET payload_json = excluded.payload_json",
                (board.name, board.model_dump_json()),
            )

    def replace_boards(self, boards: Sequence[Board]) -> None:
        """The account's boards as a read-back saw them, and no others."""
        with self._db.write() as conn:
            conn.execute("DELETE FROM pinterest_boards")
            conn.executemany(
                "INSERT INTO pinterest_boards (name, payload_json) VALUES (?, ?)",
                [(board.name, board.model_dump_json()) for board in boards],
            )

    def pins_with(self, statuses: Sequence[PinStatus]) -> list[Pin]:
        """Every week's pins at ``statuses``, in slot order."""
        marks = ", ".join("?" for _ in statuses)
        with self._db.read() as conn:
            rows = conn.execute(
                f"SELECT payload_json FROM pinterest_pins WHERE status IN ({marks}) "
                "ORDER BY slot_at, id",
                tuple(statuses),
            ).fetchall()
        return [Pin.model_validate_json(str(row[0])) for row in rows]

    def boards(self) -> list[Board]:
        with self._db.read() as conn:
            rows = conn.execute(
                "SELECT payload_json FROM pinterest_boards ORDER BY name"
            ).fetchall()
        return [Board.model_validate_json(str(row[0])) for row in rows]

    def put_seo(self, listing_name: str, variants: tuple[SeoVariant, ...]) -> None:
        with self._db.write() as conn:
            conn.execute(
                "INSERT INTO pinterest_seo (listing_name, payload_json) VALUES (?, ?) "
                "ON CONFLICT(listing_name) DO UPDATE SET payload_json = excluded.payload_json",
                (listing_name, _VARIANTS.dump_json(variants).decode()),
            )

    def seo(self, listing_name: str) -> tuple[SeoVariant, ...]:
        with self._db.read() as conn:
            row = conn.execute(
                "SELECT payload_json FROM pinterest_seo WHERE listing_name = ?", (listing_name,)
            ).fetchone()
        return () if row is None else _VARIANTS.validate_json(str(row[0]))
