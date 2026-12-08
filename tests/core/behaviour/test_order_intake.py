"""Intake turns paid Etsy receipts on custom listings into orders (technical
design, *Intake*), driven through the Etsy receipts fake seeded with spike 1's
test order (plan P4): two photo slots under one question, a text answer, no
buyer email."""

from __future__ import annotations

import json
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, override

import pytest

from etsy_listings.core.application.orders.intake import intake_alert, take_in_receipts
from etsy_listings.core.application.receipts import receipt as receipts
from etsy_listings.core.application.receipts.shown import listed
from etsy_listings.core.clients.etsy.fakes import FakeEtsyReceiptClient
from etsy_listings.core.clients.etsy.personalization import PersonalizationQuestion
from etsy_listings.core.clients.etsy.receipts import Receipt
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.conversations import CHECKOUT_NOTE, ConversationStore
from etsy_listings.core.engine.stages.etsy_personalization import (
    AppliedQuestion,
    record_question_texts,
)
from etsy_listings.core.orders import (
    CustomPart,
    OrderStore,
    ReceiptFields,
    Status,
    Variant,
    new_event,
    transitions,
)
from etsy_listings.core.orders.runs import order_runs
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing, set_etsy_shop_id
from tests.support.etsy_cassettes import cassette
from tests.support.follow_ups import FollowUps
from tests.support.listings import applied

SHOP_ID = 67961328
CUSTOM_LISTING_ID = 4630158848
"""Spike 1's listing, which the cassette's transaction names."""
PHOTO_QUESTION_ID = 1463201270401
NAME_QUESTION_ID = 1463201270403
MAIN_PHOTO = (
    "https://i.etsystatic.com/ipf/0a0a0a/9000000001/ipf_fullxfull.9000000001_test0001.jpg?version=0"
)
EXTRA_ANGLE = (
    "https://i.etsystatic.com/ipf/0b0b0b/9000000002/ipf_fullxfull.9000000002_test0002.jpg?version=0"
)
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)

PHOTO = {
    "id": "photo",
    "type": "photo",
    "label": "Photo of your pet",
    "required": True,
    "fills": "subject",
}
NAME = {
    "id": "name",
    "type": "text",
    "label": "Name to add (optional)",
    "max_length": 12,
    "fills": "name",
}


class Photos:
    """Etsy's public upload URLs, answering with the bytes a test gave each."""

    def __init__(self) -> None:
        self.files = {MAIN_PHOTO: b"main-jpeg", EXTRA_ANGLE: b"extra-jpeg"}
        self.fetched: list[str] = []

    def __call__(self, url: str) -> bytes:
        self.fetched.append(url)
        return self.files[url]


def _deployed(
    workspace: Workspace, questions: Sequence[dict[str, Any]], ids: Sequence[int]
) -> None:
    """Record ``questions`` under the Etsy ids a deploy got for them, as the
    ``etsy_personalization`` stage does."""
    record_question_texts(
        workspace,
        LISTING,
        [
            AppliedQuestion(id=q["id"], type="text_input", text=q["label"], required=False)
            for q in questions
        ],
        [
            PersonalizationQuestion(
                question_id=i, question_type="text_input", question_text=q["label"]
            )
            for q, i in zip(questions, ids, strict=True)
        ],
    )


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    """The fixture listing as a custom listing live on Etsy as spike 1's listing."""
    set_etsy_shop_id(workspace_root, SHOP_ID)
    edit_listing(
        workspace_root,
        kind="custom",
        custom={"brief": "A woodcut of the {subject}.", "questions": [PHOTO, NAME]},
    )
    workspace = Workspace.discover(root_override=workspace_root)
    applied(workspace, etsy_listing_id=CUSTOM_LISTING_ID)
    _deployed(workspace, [PHOTO, NAME], [PHOTO_QUESTION_ID, NAME_QUESTION_ID])
    return workspace


def _paid(**fields: Any) -> Receipt:
    return Receipt.model_validate({**cassette("receipt-paid.json"), **fields})


def _etsy(*receipts: Receipt) -> FakeEtsyReceiptClient:
    etsy = FakeEtsyReceiptClient()
    for receipt in receipts:
        etsy.seed_receipt(SHOP_ID, receipt)
    return etsy


def _intake(workspace: Workspace, etsy: FakeEtsyReceiptClient, photos: Photos | None = None) -> Any:
    return take_in_receipts(workspace, etsy, fetch_photo=photos or Photos(), now=lambda: NOW)


def test_a_paid_receipt_on_a_custom_listing_becomes_one_order_with_its_photo_and_answers(
    workspace: Workspace,
) -> None:
    receipt = _paid()

    _intake(workspace, _etsy(receipt))

    store = OrderStore(workspace)
    assert store.receipts() == [receipt.receipt_id]
    order = store.require_custom(receipt.receipt_id)
    assert order.listing == LISTING
    assert store.require(receipt.receipt_id).buyer_first_name == "Test"
    assert (order.variant.colour, order.variant.size) == ("Black", "S")
    assert order.answers == {"photo": "photo/1.jpg", "name": "Biscuit"}
    folder = workspace.order_dir(receipt.receipt_id)
    assert (folder / "photo" / "1.jpg").read_bytes() == b"main-jpeg"
    assert (folder / "photo" / "2.jpg").read_bytes() == b"extra-jpeg"


def test_a_receipt_with_a_custom_and_a_stock_item_is_one_order_with_both_and_a_custom_part(
    workspace: Workspace,
) -> None:
    """ADR-0070, *One intake*: every paid receipt is one order; a custom listing on it adds the
    custom part."""
    custom = cassette("receipt-paid.json")["transactions"][0]
    stock = {**custom, "transaction_id": 5328706840, "listing_id": 4630158849, "variations": []}
    receipt = _paid(transactions=[custom, stock])
    etsy = _etsy(receipt)

    _intake(workspace, etsy)

    store = OrderStore(workspace)
    order = store.require(receipt.receipt_id)
    assert [i.transaction_id for i in order.items] == [custom["transaction_id"], 5328706840]
    assert order.custom is not None
    assert order.custom.listing == LISTING
    snapshot = workspace.order_file(receipt.receipt_id).read_bytes()
    events = store.events(receipt.receipt_id)

    _intake(workspace, etsy)

    assert workspace.order_file(receipt.receipt_id).read_bytes() == snapshot
    assert store.events(receipt.receipt_id) == events


def test_a_receipt_with_only_stock_items_is_an_order_without_a_custom_part(
    workspace: Workspace,
) -> None:
    stock_transaction = {
        **cassette("receipt-paid.json")["transactions"][0],
        "listing_id": 4630158849,
    }
    stock = _paid(receipt_id=4259189704, transactions=[stock_transaction])
    etsy = _etsy(stock)
    photos = Photos()

    result = _intake(workspace, etsy, photos)

    store = OrderStore(workspace)
    order = store.require(stock.receipt_id)
    assert (order.buyer_first_name, order.custom) == ("Test", None)
    assert [i.transaction_id for i in order.items] == [stock_transaction["transaction_id"]]
    assert (result.created, photos.fetched) == ((), [])
    folder = workspace.order_dir(stock.receipt_id)
    snapshot = {p.name: p.read_bytes() for p in folder.iterdir()}

    _intake(workspace, etsy)

    assert {p.name: p.read_bytes() for p in folder.iterdir()} == snapshot
    assert sorted(snapshot) == ["events.jsonl", "order.json"]


def test_the_order_keeps_how_many_shirts_the_buyer_paid_for(workspace: Workspace) -> None:
    receipt = cassette("receipt-paid.json")
    transaction = {**receipt["transactions"][0], "quantity": 2}

    _intake(workspace, _etsy(_paid(transactions=[transaction])))

    assert OrderStore(workspace).require_custom(receipt["receipt_id"]).quantity == 2


def test_a_second_run_creates_nothing_and_downloads_nothing(workspace: Workspace) -> None:
    receipt = _paid()
    etsy = _etsy(receipt)
    _intake(workspace, etsy)
    events = OrderStore(workspace).events(receipt.receipt_id)
    photos = Photos()

    again = _intake(workspace, etsy, photos)

    assert again.created == ()
    assert photos.fetched == []
    assert OrderStore(workspace).events(receipt.receipt_id) == events


def test_a_listing_set_back_to_stock_takes_orders_without_a_custom_part(
    workspace: Workspace, workspace_root: Path
) -> None:
    edit_listing(workspace_root, kind="stock", custom=None)

    result = _intake(workspace, _etsy(_paid()))

    assert result.created == ()
    assert OrderStore(workspace).require(_paid().receipt_id).custom is None


def test_answers_match_by_the_text_the_buyer_saw_after_the_questions_were_reworded(
    workspace: Workspace, workspace_root: Path
) -> None:
    """Etsy gives every question a new id on each write (spike 8): the order placed
    before the rewording names the old ids, the one after names the new."""
    reworded = [{**PHOTO, "label": "A clear photo of your pet"}, {**NAME, "label": "Pet's name"}]
    edit_listing(
        workspace_root, custom={"brief": "A woodcut of the {subject}.", "questions": reworded}
    )
    _deployed(workspace, reworded, [1463201270405, 1463201270407])
    before = _paid()
    after_transaction = cassette("receipt-paid.json")["transactions"][0]
    for variation in after_transaction["variations"]:
        if variation["question_id"] is not None:
            variation["question_id"] += 4
    after = _paid(receipt_id=4259189799, transactions=[after_transaction])

    _intake(workspace, _etsy(before, after))

    store = OrderStore(workspace)
    for receipt in (before, after):
        assert store.require_custom(receipt.receipt_id).answers == {
            "photo": "photo/1.jpg",
            "name": "Biscuit",
        }


def test_an_answer_under_an_id_no_deploy_recorded_matches_by_its_question_text(
    workspace: Workspace,
) -> None:
    """A deploy that stopped after Etsy's write, before ``generated.yaml``, left the
    ids unrecorded; a text answer still names its question."""
    workspace.generated_file(LISTING).unlink()

    _intake(workspace, _etsy(_paid()))

    order = OrderStore(workspace).require_custom(_paid().receipt_id)
    assert order.answers["name"] == "Biscuit"


def test_an_answer_that_matches_no_question_is_kept_with_a_warning(
    workspace: Workspace,
) -> None:
    workspace.generated_file(LISTING).unlink()
    receipt = _paid()

    _intake(workspace, _etsy(receipt))

    store = OrderStore(workspace)
    assert "photo" not in store.require_custom(receipt.receipt_id).answers
    [warning] = [e for e in store.events(receipt.receipt_id) if e.kind == "warning"]
    assert warning.payload["unmatched"] == ["Main photo: photo/1.jpg", "Extra angle: photo/2.jpg"]
    assert (
        workspace.order_dir(receipt.receipt_id) / "photo" / "2.jpg"
    ).read_bytes() == b"extra-jpeg"


def test_an_order_ships_by_the_date_etsy_expects_for_its_item(workspace: Workspace) -> None:
    receipt = _paid()

    _intake(workspace, _etsy(receipt))

    order = OrderStore(workspace).require(receipt.receipt_id)
    assert order.ship_by == datetime.fromtimestamp(1796684340, UTC)


def test_a_new_order_records_what_was_ordered_and_asks_for_its_photo_check(
    workspace: Workspace,
) -> None:
    receipt = _paid()

    _intake(workspace, _etsy(receipt))

    store = OrderStore(workspace)
    assert store.require_custom(receipt.receipt_id).status == "photo_check"
    events = store.events(receipt.receipt_id)
    assert [(e.kind, e.payload.get("to")) for e in events] == [
        ("status", "paid"),
        ("order", None),
        ("status", "photo_check"),
    ]
    placed = events[1].payload
    assert placed["colour"] == "Black"
    assert placed["size"] == "S"
    assert placed["photos"] == 2
    assert placed["answers"] == {"photo": "photo/1.jpg", "name": "Biscuit"}
    assert events[2].payload["job"] == "photo-check"
    assert [(run.job, run.state) for run in order_runs(store.workspace, receipt.receipt_id)] == [
        ("photo-check", "queued")
    ]


def test_the_buyer_s_note_at_checkout_is_the_first_buyer_message(workspace: Workspace) -> None:
    receipt = _paid(message_from_buyer="It's Biscuit, our Frenchie!")

    _intake(workspace, _etsy(receipt))
    _intake(workspace, _etsy(receipt))

    [message] = ConversationStore(workspace).load(receipt.receipt_id).messages()
    assert (message.message_id, message.sender, message.text, message.at_checkout) == (
        CHECKOUT_NOTE,
        "buyer",
        "It's Biscuit, our Frenchie!",
        True,
    )


def test_an_order_a_crash_left_at_paid_gets_its_order_event_and_photo_check(
    workspace: Workspace,
) -> None:
    receipt = _paid()
    store = OrderStore(workspace)
    order = CustomPart(
        receipt=receipt.receipt_id,
        listing=LISTING,
        variant=Variant(colour="Black", size="S"),
        answers={"name": "Biscuit"},
    )
    transitions.intake(store, order, at=NOW)

    result = _intake(workspace, _etsy(receipt))

    assert result.created == ()
    assert store.require_custom(receipt.receipt_id).status == "photo_check"
    kinds = [e.kind for e in store.events(receipt.receipt_id)]
    assert kinds == ["status", "order", "status"]


class Asked(FakeEtsyReceiptClient):
    """Remembers each ``since`` intake asked Etsy for."""

    def __init__(self) -> None:
        super().__init__()
        self.since: list[int] = []

    @override
    def receipts_changed_since(self, shop_id: int, since: int) -> list[Receipt]:
        self.since.append(since)
        return super().receipts_changed_since(shop_id, since)


def test_each_run_asks_only_for_receipts_changed_since_the_last_with_an_hour_s_overlap(
    workspace: Workspace,
) -> None:
    """The watermark is on disk, so a restarted server does not re-read the shop."""
    etsy = Asked()
    later = NOW + timedelta(hours=1)

    take_in_receipts(workspace, etsy, fetch_photo=Photos(), now=lambda: NOW)
    take_in_receipts(workspace, etsy, fetch_photo=Photos(), now=lambda: later)

    first_run = NOW - timedelta(days=30)
    assert etsy.since == [
        int(first_run.timestamp()),
        int((NOW - timedelta(hours=1)).timestamp()),
    ]


def test_the_first_run_starts_from_the_earlier_of_the_two_old_watermarks_then_removes_them(
    workspace: Workspace,
) -> None:
    """ADR-0070: the custom intake and the follow-ups sync each kept a watermark; the one intake
    reads from the earlier, so neither misses a receipt, and keeps its own from then on."""
    custom_read = NOW - timedelta(hours=3)
    follow_ups_read = NOW - timedelta(hours=5)
    state = workspace.root / ".state"
    state.mkdir(exist_ok=True)
    (state / "etsy-receipts.json").write_bytes(
        json.dumps({"read_at": int(custom_read.timestamp())}).encode()
    )
    (state / "follow-ups-sync.json").write_bytes(
        json.dumps({"read_at": follow_ups_read.isoformat(), "listing_images": {}}).encode()
    )
    etsy = Asked()

    take_in_receipts(workspace, etsy, fetch_photo=Photos(), now=lambda: NOW)
    take_in_receipts(workspace, etsy, fetch_photo=Photos(), now=lambda: NOW + timedelta(hours=1))

    assert etsy.since == [
        int((follow_ups_read - timedelta(hours=1)).timestamp()),
        int((NOW - timedelta(hours=1)).timestamp()),
    ]
    assert not (state / "etsy-receipts.json").exists()


def test_a_receipt_whose_photo_failed_is_read_again_next_run_and_the_rest_go_ahead(
    workspace: Workspace,
) -> None:
    failing = _paid(updated_timestamp=int(NOW.timestamp()) - 600)
    other_transaction = cassette("receipt-paid.json")["transactions"][0]
    other_transaction["variations"] = other_transaction["variations"][:2]
    other = _paid(receipt_id=4259189800, transactions=[other_transaction])
    etsy = Asked()
    for receipt in (failing, other):
        etsy.seed_receipt(SHOP_ID, receipt)
    broken = Photos()
    del broken.files[MAIN_PHOTO]

    result = take_in_receipts(workspace, etsy, fetch_photo=broken, now=lambda: NOW)

    assert result.created == (other.receipt_id,)
    assert OrderStore(workspace).load_custom(failing.receipt_id) is None

    take_in_receipts(workspace, etsy, fetch_photo=Photos(), now=lambda: NOW + timedelta(hours=1))

    assert etsy.since[-1] <= failing.updated_timestamp
    assert OrderStore(workspace).require_custom(failing.receipt_id).status == "photo_check"


def test_a_custom_receipt_whose_custom_part_failed_is_no_order_until_the_retry_makes_it(
    workspace: Workspace,
) -> None:
    """A custom receipt never reads as a regular order: no follow-up becomes due or is read
    for it, and the Orders page doesn't list it, until its custom part exists."""
    failing = _paid(updated_timestamp=int(NOW.timestamp()) - 600)
    etsy = _etsy(failing)
    broken = Photos()
    del broken.files[MAIN_PHOTO]

    _intake(workspace, etsy, broken)

    assert OrderStore(workspace).load(failing.receipt_id) is None
    assert FollowUps(workspace).load(failing.receipt_id) is None
    assert listed(workspace, now=NOW) == []

    take_in_receipts(workspace, etsy, fetch_photo=Photos(), now=lambda: NOW + timedelta(hours=1))

    order = OrderStore(workspace).require(failing.receipt_id)
    assert order.custom is not None
    assert [i.transaction_id for i in order.items] == [
        t.transaction_id for t in failing.transactions
    ]
    found = receipts.load(workspace, failing.receipt_id)
    assert found is not None
    assert found.phase == "custom"


def test_a_failed_receipt_without_a_change_time_doesn_t_rewind_to_the_shop_s_history(
    workspace: Workspace,
) -> None:
    failing = _paid(updated_timestamp=None)

    class Undated(Asked):
        """Etsy listing a receipt with no ``updated_timestamp``."""

        @override
        def receipts_changed_since(self, shop_id: int, since: int) -> list[Receipt]:
            super().receipts_changed_since(shop_id, since)
            return [failing]

    etsy = Undated()
    broken = Photos()
    del broken.files[MAIN_PHOTO]
    take_in_receipts(workspace, etsy, fetch_photo=broken, now=lambda: NOW)

    take_in_receipts(workspace, etsy, fetch_photo=broken, now=lambda: NOW + timedelta(hours=1))

    assert etsy.since[-1] == etsy.since[0]


def _cancelled(status: str = "Canceled") -> Receipt:
    return _paid(status=status, updated_timestamp=int(NOW.timestamp()) + 60)


def _ordered(workspace: Workspace, status: Status, **fields: Any) -> None:
    """An order already at ``status``, as the steps after intake would leave it."""
    receipt = _paid().receipt_id
    order = CustomPart(
        receipt=receipt, listing=LISTING, variant=Variant(colour="Black", size="S"), status=status
    )
    start = ReceiptFields(receipt=receipt, ordered_at=NOW, **fields)
    OrderStore(workspace).create_custom(order, new_event("status", NOW, to=status), fields=start)


@pytest.mark.parametrize("status", ["Canceled", "Fully Refunded"])
def test_a_cancelled_receipt_moves_its_order_to_cancelled(
    workspace: Workspace, status: str
) -> None:
    _intake(workspace, _etsy(_paid()))

    _intake(workspace, _etsy(_cancelled(status)))

    order = OrderStore(workspace).require_custom(_paid().receipt_id)
    assert order.status == "cancelled"
    assert not order.printify_cancel_needed


def test_cancelling_an_order_on_hold_in_printify_records_that_printify_s_needs_cancelling(
    workspace: Workspace,
) -> None:
    _ordered(workspace, "on_hold_in_printify", printify_order_id="65f1c0de")

    _intake(workspace, _etsy(_cancelled()))

    order = OrderStore(workspace).require_custom(_paid().receipt_id)
    assert (order.status, order.printify_cancel_needed) == ("cancelled", True)


def test_a_receipt_cancelled_before_intake_is_a_cancelled_order_with_no_custom_part(
    workspace: Workspace,
) -> None:
    _intake(workspace, _etsy(_cancelled()))

    order = OrderStore(workspace).require(_paid().receipt_id)
    assert (order.cancelled_at, order.custom) == (NOW, None)


def test_an_order_cancelled_in_production_is_flagged_to_the_seller_once(
    workspace: Workspace,
) -> None:
    """design.md, *Flow*: an order already in production is flagged, not cancelled."""
    _ordered(workspace, "in_production", printify_order_id="65f1c0de")
    etsy = _etsy(_cancelled())

    _intake(workspace, etsy)
    _intake(workspace, etsy)

    store = OrderStore(workspace)
    assert store.require_custom(_paid().receipt_id).status == "in_production"
    warnings = [e for e in store.events(_paid().receipt_id) if e.kind == "warning"]
    assert [w.payload["title"] for w in warnings] == [
        "Cancelled on Etsy while in production: cancel it in Printify yourself"
    ]


def test_a_receipt_not_yet_paid_waits_for_the_run_that_sees_it_paid(
    workspace: Workspace,
) -> None:
    receipt = _paid()

    _intake(workspace, _etsy(_paid(status="Payment Processing", is_paid=False)))
    assert OrderStore(workspace).receipts() == []

    assert _intake(workspace, _etsy(receipt)).created == (receipt.receipt_id,)


def test_a_second_custom_item_on_the_receipt_is_named_in_a_warning_not_lost(
    workspace: Workspace,
) -> None:
    """An order is one receipt: the first custom item is designed, and the seller is
    told about the others."""
    first = cassette("receipt-paid.json")["transactions"][0]
    second = {**first, "transaction_id": 5328706839}
    receipt = _paid(transactions=[first, second])

    _intake(workspace, _etsy(receipt))

    [warning] = [e for e in OrderStore(workspace).events(receipt.receipt_id) if e.kind == "warning"]
    assert warning.payload["title"] == "More custom items on this receipt than this order designs"
    assert warning.payload["items"] == [{"listing": LISTING, "transaction": 5328706839}]


def test_a_crash_before_the_events_landed_gets_them_all_back_on_the_next_run(
    workspace: Workspace,
) -> None:
    """``order.json`` was written and the process died before its events: the next run makes
    the status, Order placed and the warnings again from the receipt, and the conversation keeps
    the checkout note once."""
    receipt = _paid(message_from_buyer="It's Biscuit!")
    _intake(workspace, _etsy(receipt))
    store = OrderStore(workspace)
    order_file = workspace.order_file(receipt.receipt_id)
    snapshot = json.loads(order_file.read_bytes())
    snapshot["custom"]["status"] = "paid"
    order_file.write_bytes(json.dumps(snapshot).encode())
    workspace.order_events_file(receipt.receipt_id).write_bytes(b"")
    photos = Photos()

    _intake(workspace, _etsy(receipt), photos)

    kinds = [e.kind for e in store.events(receipt.receipt_id)]
    assert kinds == ["status", "order", "status"]
    said = ConversationStore(workspace).load(receipt.receipt_id).messages()
    assert [m.text for m in said] == ["It's Biscuit!"]
    assert photos.fetched == [], "the photos it already saved are kept"


class Down(FakeEtsyReceiptClient):
    @override
    def receipts_changed_since(self, shop_id: int, since: int) -> list[Receipt]:
        raise EtsyApiError(503, error="Etsy is down")


def test_three_failed_syncs_in_a_row_raise_the_intake_alert_and_a_good_sync_clears_it(
    workspace: Workspace,
) -> None:
    for _ in range(2):
        with pytest.raises(EtsyApiError):
            _intake(workspace, Down())
    assert intake_alert(workspace) is None

    with pytest.raises(EtsyApiError):
        _intake(workspace, Down())

    alert = intake_alert(workspace)
    assert alert is not None
    assert "last 3 order syncs" in alert
    assert "Etsy is down" in alert

    _intake(workspace, _etsy())

    assert intake_alert(workspace) is None


def test_a_sync_where_a_receipt_failed_counts_as_failed(workspace: Workspace) -> None:
    broken = Photos()
    del broken.files[MAIN_PHOTO]
    receipt = _paid()

    for _ in range(3):
        _intake(workspace, _etsy(receipt), broken)

    alert = intake_alert(workspace)
    assert alert is not None
    assert f"receipt {receipt.receipt_id}" in alert
