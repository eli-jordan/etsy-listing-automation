"""``etsy-listings migrate orders``: each follow-up moves into its order, a custom order's
``order.json`` becomes the order's custom part, and the app refuses a workspace that still
needs it (ADR-0070; plan PR 3)."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application import order_migration
from etsy_listings.core.application.conversation_migration import follow_up_file, follow_ups_dir
from etsy_listings.core.application.order_migration import (
    ConversationsFirstError,
    UnmigratedOrdersError,
    migrate,
    refuse_unmigrated,
)
from etsy_listings.core.application.records_move import record_name
from etsy_listings.core.follow_ups.tracking import carrier_tracking_url
from etsy_listings.core.orders import OrderStore, Parcel
from etsy_listings.core.orders.events import FollowUpFact
from etsy_listings.core.orders.runs import AgentThread, order_thread
from etsy_listings.core.workspace.workspace import Workspace

from tests.support import old_records as old
from tests.support.follow_ups import FollowUps

REGULAR = 4270000001
BEFORE_SHIPPING = 4270000002
SHIPPED = 4270000003
CANCELLED = 4270000004
AT = datetime(2026, 11, 20, 9, 0, tzinfo=UTC)
DAY = timedelta(days=1)
NOW = datetime(2026, 12, 8, 12, 0, 5, tzinfo=UTC)
ITEM = {"transaction_id": 11, "listing_id": 22, "title": "Pet portrait tee", "quantity": 1}


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


def _old_workspace(workspace: Workspace) -> None:
    """A regular order, a custom order before shipping, a shipped custom order with its
    follow-up and a cancelled custom order with its follow-up, as the app kept them before
    ADR-0070."""
    old.write_follow_up(
        workspace,
        old.follow_up_v2(
            REGULAR,
            AT,
            items=[ITEM],
            shipped_at=(AT + timedelta(days=2)).isoformat(),
            parcels=[{"number": "1Z9", "carrier": "UPS", "url": None}],
            messages={"shipped": {"sent_at": AT.isoformat(), "message_id": "e1", "skipped": None}},
            replies=[{"message_id": "m1", "read_attempts": 1, "read_error": None, "sent_at": None}],
            thread={"thread_id": "t-9", "link": "http://t3/t-9"},
        ),
    )
    old.write_order(workspace, old.custom_order(BEFORE_SHIPPING, AT, status="proof_sent"))
    old.write_order(
        workspace,
        old.custom_order(
            SHIPPED,
            AT,
            status="shipped",
            printify_order_id="6b0dc503",
            printify_order_label="28877318.5",
            tracking=[
                {"number": "1Z1", "carrier": "UPS", "at": AT.isoformat()},
                {"number": "9400", "carrier": "USPS", "at": (AT + DAY).isoformat()},
            ],
        ),
    )
    old.write_follow_up(
        workspace,
        old.follow_up_v2(
            SHIPPED,
            AT,
            buyer_first_name="Lena",
            buyer_user_id=77,
            items=[ITEM],
            ship_by=(AT + timedelta(days=5)).isoformat(),
            shipped_at=(AT + timedelta(days=4)).isoformat(),
            conversation_id=901,
            parcels=[{"number": "1Z1", "carrier": "UPS", "url": "https://ups.example/1Z1"}],
            review={"rating": 5, "text": "Lovely", "at": AT.isoformat()},
        ),
    )
    old.write_order(workspace, old.custom_order(CANCELLED, AT, status="cancelled"))
    old.write_follow_up(
        workspace,
        old.follow_up_v2(CANCELLED, AT, items=[ITEM], cancelled_at=AT.isoformat()),
    )


def _written(workspace: Workspace, receipt: int) -> dict[str, object]:
    raw = json.loads(workspace.order_file(receipt).read_bytes())
    assert isinstance(raw, dict)
    return raw


def _files(workspace: Workspace) -> dict[str, bytes]:
    """Named as the run's copies name them (``records_move.record_name``)."""
    return {
        record_name(workspace, p): p.read_bytes()
        for folder in (workspace.orders_dir(), follow_ups_dir(workspace))
        if folder.is_dir()
        for p in sorted(folder.rglob("*"))
        if p.is_file()
    }


def test_each_record_moves_into_one_order_json(workspace: Workspace) -> None:
    _old_workspace(workspace)

    summary = migrate(workspace, dry_run=False, now=NOW)

    assert summary.receipts == [REGULAR, BEFORE_SHIPPING, SHIPPED, CANCELLED]
    assert summary.kept == []
    assert not list(follow_ups_dir(workspace).glob("*.json"))

    regular = _written(workspace, REGULAR)
    assert (regular["schema"], regular["custom"]) == (2, None)
    assert regular["parcels"] == [
        {"number": "1Z9", "carrier": "UPS", "url": None, "pushed_at": None}
    ]
    assert regular["follow_up"] == {
        "messages": {
            "shipped": {"sent_at": "2026-11-20T09:00:00Z", "message_id": "e1", "skipped": None}
        },
        "review": None,
        "review_request_queued_at": None,
        "handled_at": None,
    }
    assert regular["replies"] == [
        {
            "message_id": "m1",
            "vocabulary": "follow_up",
            "read_attempts": 1,
            "read_error": None,
            "sent_at": None,
            "kinds": [],
        }
    ]
    assert order_thread(workspace, REGULAR) == AgentThread(thread_id="t-9", link="http://t3/t-9")

    before_shipping = _written(workspace, BEFORE_SHIPPING)
    assert before_shipping["follow_up"] == {
        "messages": {},
        "review": None,
        "review_request_queued_at": None,
        "handled_at": None,
    }
    assert before_shipping["replies"] == []
    custom = before_shipping["custom"]
    assert isinstance(custom, dict)
    assert (custom["status"], custom["listing"], custom["answers"]) == (
        "proof_sent",
        "western-pet-portrait-tee",
        {"photo": "photo/1.jpg"},
    )
    assert not set(custom) & {"receipt", "schema", "ordered_at", "buyer_first_name", "ship_by"}
    assert not set(custom) & {"tracking", "printify_order_id", "printify_order_label"}
    assert (before_shipping["buyer_first_name"], before_shipping["ordered_at"]) == (
        "Lena",
        "2026-11-20T09:00:00Z",
    )

    shipped = OrderStore(workspace).require(SHIPPED)
    assert shipped.custom is not None
    assert shipped.custom.status == "shipped"
    assert shipped.parcels == [
        Parcel(number="1Z1", carrier="UPS", url="https://ups.example/1Z1", pushed_at=AT),
        Parcel(
            number="9400",
            carrier="USPS",
            url=carrier_tracking_url("USPS", "9400"),
            pushed_at=AT + DAY,
        ),
    ]
    assert (shipped.printify_order_id, shipped.printify_order_label) == ("6b0dc503", "28877318.5")
    assert shipped.follow_up is not None
    assert shipped.follow_up.review is not None
    assert (shipped.buyer_user_id, shipped.conversation_id) == (77, 901)
    assert [i.transaction_id for i in shipped.items] == [11]

    cancelled = OrderStore(workspace).require(CANCELLED)
    assert cancelled.cancelled_at == AT
    assert cancelled.custom is not None
    assert cancelled.custom.status == "cancelled"


def _facts(workspace: Workspace, receipt: int) -> list[tuple[str, datetime, str]]:
    return [
        (e.id, e.at, body.title)
        for e in OrderStore(workspace).events(receipt)
        if isinstance(body := e.body, FollowUpFact)
    ]


def test_each_order_s_log_gains_what_its_fields_say_happened(workspace: Workspace) -> None:
    """Dated as the fields say; a custom order's own log has its order, shipment and
    cancellation already (ADR-0070, *Consequences*)."""
    _old_workspace(workspace)
    placed = {"id": "e0", "at": AT.isoformat(), "kind": "order", "payload": {}}
    events = workspace.order_events_file(SHIPPED)
    events.write_bytes(json.dumps(placed).encode() + b"\n")

    migrate(workspace, dry_run=False, now=NOW)

    assert _facts(workspace, REGULAR) == [
        ("follow-up-ordered", AT, "Ordered"),
        ("follow-up-shipped", AT + timedelta(days=2), "Shipped with UPS"),
    ]
    assert _facts(workspace, SHIPPED) == [("follow-up-review", AT, "Left a review ★★★★★")]
    assert [e.id for e in OrderStore(workspace).events(SHIPPED)] == ["e0", "follow-up-review"]
    assert (_facts(workspace, BEFORE_SHIPPING), _facts(workspace, CANCELLED)) == ([], [])


def test_the_stores_read_the_migrated_orders(workspace: Workspace) -> None:
    _old_workspace(workspace)

    migrate(workspace, dry_run=False, now=NOW)

    orders = OrderStore(workspace)
    assert [o.receipt for o in orders.all_custom()] == [BEFORE_SHIPPING, SHIPPED, CANCELLED]
    follow_ups = FollowUps(workspace)
    assert follow_ups.receipts() == [REGULAR, BEFORE_SHIPPING, SHIPPED, CANCELLED]
    assert follow_ups.require(REGULAR).message("shipped").message_id == "e1"


def test_every_changed_file_is_copied_first(workspace: Workspace) -> None:
    _old_workspace(workspace)
    before = _files(workspace)

    summary = migrate(workspace, dry_run=False, now=NOW)

    assert summary.backup is not None
    assert summary.backup.name == "orders-20261208T120005Z"
    copied = {
        p.relative_to(summary.backup).as_posix(): p.read_bytes()
        for p in summary.backup.rglob("*")
        if p.is_file()
    }
    assert copied == before


def test_a_second_run_changes_nothing(workspace: Workspace) -> None:
    _old_workspace(workspace)
    migrate(workspace, dry_run=False, now=NOW)
    before = _files(workspace)

    again = migrate(workspace, dry_run=False, now=NOW + timedelta(hours=1))

    assert (again.receipts, again.backup, again.kept) == ([], None, [])
    assert _files(workspace) == before


def test_a_run_cut_short_after_the_order_was_written_finishes_the_follow_up(
    workspace: Workspace,
) -> None:
    _old_workspace(workspace)
    follow_up = follow_up_file(workspace, SHIPPED).read_bytes()
    migrate(workspace, dry_run=False, now=NOW)
    merged = _written(workspace, SHIPPED)
    follow_ups_dir(workspace).mkdir()
    follow_up_file(workspace, SHIPPED).write_bytes(follow_up)

    again = migrate(workspace, dry_run=False, now=NOW + timedelta(hours=1))

    assert again.receipts == [SHIPPED]
    assert _written(workspace, SHIPPED) == merged
    assert not follow_up_file(workspace, SHIPPED).exists()


def test_a_dry_run_writes_nothing(workspace: Workspace) -> None:
    _old_workspace(workspace)
    before = _files(workspace)

    summary = migrate(workspace, dry_run=True, now=NOW)

    assert summary.receipts == [REGULAR, BEFORE_SHIPPING, SHIPPED, CANCELLED]
    assert summary.backup is None
    assert _files(workspace) == before
    assert not workspace.migrations_dir().exists()


def test_a_file_that_does_not_convert_is_kept_with_the_reason(workspace: Workspace) -> None:
    _old_workspace(workspace)
    old.write_follow_up(workspace, old.follow_up_v2(4270000009, AT, surprise=True))
    workspace.order_file(SHIPPED).write_bytes(b"{torn")

    summary = migrate(workspace, dry_run=False, now=NOW)

    assert summary.receipts == [REGULAR, BEFORE_SHIPPING, CANCELLED]
    assert [line.split(":")[0] for line in summary.kept] == [
        f".state/orders/{SHIPPED}/order.json",
        "follow-ups/4270000009.json",
    ]
    assert follow_up_file(workspace, 4270000009).is_file()
    assert follow_up_file(workspace, SHIPPED).is_file()
    with pytest.raises(UnmigratedOrdersError):
        refuse_unmigrated(workspace)


def test_the_app_refuses_a_workspace_with_follow_up_files_or_old_orders(
    workspace: Workspace,
) -> None:
    refuse_unmigrated(workspace)
    old.write_order(workspace, old.custom_order(BEFORE_SHIPPING, AT))

    with pytest.raises(UnmigratedOrdersError, match="etsy-listings migrate orders --root"):
        refuse_unmigrated(workspace)
    assert order_migration.pending(workspace) == [BEFORE_SHIPPING]

    migrate(workspace, dry_run=False, now=NOW)
    refuse_unmigrated(workspace)
    old.write_follow_up(workspace, old.follow_up_v2(REGULAR, AT))
    assert order_migration.pending(workspace) == [REGULAR]


def test_conversations_are_migrated_first(workspace: Workspace) -> None:
    old.write_follow_up(workspace, old.follow_up(REGULAR, AT))

    with pytest.raises(ConversationsFirstError, match="etsy-listings migrate conversations"):
        migrate(workspace, dry_run=False, now=NOW)
    assert follow_up_file(workspace, REGULAR).is_file()
