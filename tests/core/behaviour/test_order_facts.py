"""What happens to an order outside its custom part is written to its log when the app learns it
(ADR-0070, *Consequences*): the order, its shipment, delivery, review and cancellation, and the
seller's early review choice once the request went out. Each fact once, dated as the order's
fields say; a custom order's own log already has its order, shipment and cancellation."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.follow_ups import actions
from etsy_listings.core.follow_ups import FollowUp, Review, SentOrSkipped
from etsy_listings.core.orders import CustomPart, OrderStore, ReceiptFields, Variant, transitions
from etsy_listings.core.orders.events import FollowUpFact
from etsy_listings.core.orders.model import Parcel
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING
from tests.support.follow_ups import FollowUps

RECEIPT = 4270000001
ORDERED = datetime(2026, 11, 20, 9, 0, tzinfo=UTC)


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


def _at(days: float) -> datetime:
    return ORDERED + timedelta(days=days)


def _facts(workspace: Workspace) -> list[tuple[str, datetime, str, str | None]]:
    found = []
    for event in OrderStore(workspace).events(RECEIPT):
        body = event.body
        if isinstance(body, FollowUpFact):
            found.append((event.id, event.at, body.title, body.detail))
    return found


def _regular(workspace: Workspace, **fields: object) -> FollowUps:
    store = FollowUps(workspace)
    store.save(FollowUp(receipt=RECEIPT, ordered_at=ORDERED, buyer_first_name="Sam", **fields))
    return store


def test_a_regular_order_logs_each_fact_once_as_it_is_learned(workspace: Workspace) -> None:
    store = _regular(workspace)
    shipped = {"shipped_at": _at(2), "parcels": [Parcel(number="1Z9", carrier="UPS")]}
    store.update(RECEIPT, lambda f: f.model_copy(update=shipped))
    store.update(RECEIPT, lambda f: f.model_copy(update={"delivered_at": _at(5)}))
    review = Review(rating=4, text="Nice", at=_at(9))
    for _ in range(2):
        store.update(RECEIPT, lambda f: f.model_copy(update={"review": review}))

    assert _facts(workspace) == [
        ("follow-up-ordered", ORDERED, "Ordered", None),
        ("follow-up-shipped", _at(2), "Shipped with UPS", "1Z9"),
        ("follow-up-delivered", _at(5), "Delivered", "Printify reported it delivered"),
        ("follow-up-review", _at(9), "Left a review ★★★★", "Nice"),
    ]


def test_a_cancellation_is_logged(workspace: Workspace) -> None:
    store = _regular(workspace)
    store.update(RECEIPT, lambda f: f.model_copy(update={"cancelled_at": _at(1)}))

    assert [fact[:3] for fact in _facts(workspace)][1:] == [
        ("follow-up-cancelled", _at(1), "Cancelled on Etsy")
    ]


def test_the_early_review_choice_is_logged_once_the_request_is_sent(workspace: Workspace) -> None:
    _regular(
        workspace,
        shipped_at=_at(2),
        delivered_at=_at(5),
        messages={"delivered": SentOrSkipped(sent_at=_at(6))},
    )
    actions.prepare_review_request(workspace, RECEIPT, at=_at(7))
    assert "follow-up-review_chosen" not in [fact[0] for fact in _facts(workspace)]

    actions.mark_sent(workspace, RECEIPT, "review-request", SentOrSkipped(sent_at=_at(7.5)))

    [chose] = [fact for fact in _facts(workspace) if fact[0] == "follow-up-review_chosen"]
    assert chose[1:3] == (_at(7), "You chose to ask for a review before the buyer replied")


def test_a_custom_order_logs_only_what_its_own_log_lacks(workspace: Workspace) -> None:
    orders = OrderStore(workspace)
    custom = CustomPart(
        receipt=RECEIPT, listing=FIXTURE_LISTING, variant=Variant(colour="Ivory", size="M")
    )
    fields = ReceiptFields(receipt=RECEIPT, ordered_at=ORDERED)
    transitions.intake(orders, custom, at=ORDERED, fields=fields)
    shared = {"shipped_at": _at(2), "delivered_at": _at(5), "cancelled_at": _at(6)}
    review = Review(rating=5, at=_at(9))
    FollowUps(workspace).update(
        RECEIPT, lambda f: f.model_copy(update={**shared, "review": review})
    )

    assert [fact[0] for fact in _facts(workspace)] == ["follow-up-delivered", "follow-up-review"]
