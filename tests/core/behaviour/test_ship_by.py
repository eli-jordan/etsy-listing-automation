"""An order that may miss Etsy's ship-by date: when the app says so, the later dates it offers,
and what moving the date on Etsy changes. The dates are the last minute of the shop's day, as
Etsy writes them."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.orders import ship_by as actions
from etsy_listings.core.application.receipts import reports
from etsy_listings.core.application.receipts.reports import SentReport
from etsy_listings.core.application.receipts.shown import ReceiptShown, receipt_shown
from etsy_listings.core.conversations import ConversationStore
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.follow_ups import FollowUp
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.orders.model import PrintifyShip, ReceiptFields
from etsy_listings.core.orders.ship_by import (
    days_late,
    extension_dates,
    local_day,
    risk,
    suggested_date,
)
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.follow_ups import FollowUps

RECEIPT = 4271500001
DUE = datetime(2026, 12, 21, 23, 59).astimezone()
SOON = DUE - timedelta(hours=30)
ORDERED = DUE - timedelta(days=6)


def _estimate(day: int) -> datetime:
    """As Printify writes an estimate: midnight UTC."""
    return datetime(2026, 12, day, tzinfo=UTC)


def _order(printify: PrintifyShip | None = None, **fields: object) -> ReceiptFields:
    values = {"ship_by": DUE, "printify_ship": printify, **fields}
    return ReceiptFields(receipt=RECEIPT, ordered_at=ORDERED, **values)  # type: ignore[arg-type]  # -- a test names the fields


def _making(day: int | None) -> PrintifyShip:
    ships_at = _estimate(day) if day else None
    return PrintifyShip(status="in-production", ships_at=ships_at)


@pytest.mark.parametrize(
    ("printify", "why"),
    [
        (_making(24), "Printify expects to ship it on 24 Dec"),
        (_making(None), "Printify gives no ship date"),
        (PrintifyShip(status=None), "Printify has no order for it yet"),
        (PrintifyShip(status="on-hold"), "It's still on hold in Printify"),
        (
            PrintifyShip(status="has-issues", ships_at=_estimate(20)),
            "Printify reports a problem with the order",
        ),
    ],
)
def test_a_late_order_is_at_risk_from_the_day_before(printify: PrintifyShip, why: str) -> None:
    assert risk(_order(printify), SOON) == why
    assert risk(_order(printify), DUE - timedelta(hours=40)) is None


@pytest.mark.parametrize(
    "order",
    [
        pytest.param(_order(_making(21)), id="ships on the day it is due"),
        pytest.param(_order(PrintifyShip(status="fulfilled")), id="Printify shipped it"),
        pytest.param(_order(None), id="Printify was never asked"),
        pytest.param(_order(_making(24), shipped_at=SOON), id="shipped"),
        pytest.param(_order(_making(24), cancelled_at=SOON), id="cancelled"),
        pytest.param(_order(_making(24), ship_by=None), id="no ship-by date"),
        pytest.param(_order(_making(24), ship_by_dismissed=DUE), id="dismissed"),
    ],
)
def test_an_order_that_is_not_late_is_not_at_risk(order: ReceiptFields) -> None:
    assert risk(order, SOON) is None


def test_an_order_past_its_date_is_at_risk_whatever_printify_expected() -> None:
    assert risk(_order(_making(20)), DUE + timedelta(hours=2)) == (
        "The ship-by date has passed and it hasn't shipped"
    )


@pytest.mark.parametrize(
    ("order", "now", "late"),
    [
        (_order(_making(24)), SOON, 3),
        (_order(_making(20)), SOON, 0),
        (_order(PrintifyShip(status="on-hold")), SOON, 0),
        (_order(PrintifyShip(status="on-hold")), DUE + timedelta(days=2), 2),
        (_order(_making(30)), DUE + timedelta(days=2), 9),
        (_order(_making(24), shipped_at=SOON), DUE + timedelta(days=2), 0),
    ],
)
def test_days_late_counts_the_days_gone_by_or_to_printifys_estimate(
    order: ReceiptFields, now: datetime, late: int
) -> None:
    assert days_late(order, now) == late


def test_every_date_offered_is_after_printifys_estimate() -> None:
    order = _order(_making(24))

    dates = extension_dates(order, SOON)

    assert [local_day(d).day for d in dates[:2]] == [25, 26]
    assert dates[-1] - DUE == timedelta(days=21)
    suggested = suggested_date(order, SOON)
    assert suggested is not None
    assert local_day(suggested).day == 26


def test_an_estimate_at_the_end_of_etsys_limit_still_gets_a_date_after_it() -> None:
    last = DUE + timedelta(days=21)
    estimate = datetime.combine(local_day(last) - timedelta(days=1), datetime.min.time(), UTC)
    late = PrintifyShip(status="in-production", ships_at=estimate)

    assert suggested_date(_order(late), SOON) == last


def test_no_date_is_offered_when_the_estimate_is_past_etsys_limit() -> None:
    late = PrintifyShip(status="in-production", ships_at=_estimate(21) + timedelta(days=30))

    assert extension_dates(_order(late), SOON) == []
    assert suggested_date(_order(late), SOON) is None


def test_without_an_estimate_a_week_later_is_suggested() -> None:
    assert suggested_date(_order(_making(None)), SOON) == DUE + timedelta(days=7)


def test_etsy_takes_no_change_once_the_date_has_passed() -> None:
    assert extension_dates(_order(_making(24)), DUE + timedelta(hours=1)) == []


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


def _save(workspace: Workspace, **fields: object) -> None:
    values = {"ship_by": DUE, "printify_ship": _making(24), **fields}
    FollowUps(workspace).save(
        FollowUp(receipt=RECEIPT, ordered_at=ORDERED, buyer_first_name="Kat", **values)  # type: ignore[arg-type]  # -- a test names the fields
    )


def _shown(workspace: Workspace, now: datetime = SOON) -> ReceiptShown:
    shown = receipt_shown(workspace, RECEIPT, now=now)
    assert shown is not None
    return shown


def test_an_order_at_risk_needs_the_seller_without_repeating_the_dates(
    workspace: Workspace,
) -> None:
    _save(workspace)

    shown = _shown(workspace)

    assert (shown.group, shown.tone, shown.label) == ("needs_you", "warn", "Ship-by date at risk")
    assert shown.ship_by_risk == "Printify expects to ship it on 24 Dec"
    assert (shown.next, shown.next_step.kind, shown.next_step.body) == ("", "ship_by", "")


def test_an_order_at_risk_says_why_when_the_dates_dont(workspace: Workspace) -> None:
    _save(workspace, printify_ship=PrintifyShip(status="on-hold", ships_at=_estimate(24)))

    shown = _shown(workspace)

    assert shown.next == "It's still on hold in Printify"
    assert shown.next_step.body == "It's still on hold in Printify."


def test_approving_in_printify_stays_next_on_a_held_order_at_risk(workspace: Workspace) -> None:
    _save(
        workspace,
        printify_ship=PrintifyShip(status="on-hold"),
        printify_approval_url="https://printify.example/o/1",
    )

    shown = _shown(workspace)

    assert shown.next_step.kind == "printify_approval"
    assert shown.ship_by_risk == "It's still on hold in Printify"


def test_a_moved_date_holds_before_etsy_reports_it_and_clears_the_warning(
    workspace: Workspace,
) -> None:
    _save(workspace)
    to = DUE + timedelta(days=5)

    actions.record_extension(workspace, RECEIPT, to, at=SOON)
    actions.record_extension(workspace, RECEIPT, to, at=SOON + timedelta(minutes=1))

    order = OrderStore(workspace).require(RECEIPT)
    assert order.due_to_ship == to
    assert order.ship_by_change is not None
    assert order.ship_by_change.at == SOON
    assert extension_dates(order, SOON) == []
    assert _shown(workspace).group == "waiting"
    titles = [e.title for e in _shown(workspace).entries]
    assert "Ship-by date moved to Dec 26 on Etsy" in titles
    assert _shown(workspace, to - timedelta(hours=10)).ship_by_risk is None


@pytest.mark.parametrize(
    ("fields", "days"),
    [({}, 22), ({"shipped_at": SOON}, 5), ({"ship_by": None}, 5)],
    ids=["too late for Etsy", "already shipped", "no date to move"],
)
def test_a_date_etsy_would_refuse_is_refused(
    workspace: Workspace, fields: dict[str, object], days: int
) -> None:
    _save(workspace, **fields)

    with pytest.raises(RefusedError):
        actions.record_extension(workspace, RECEIPT, DUE + timedelta(days=days), at=SOON)


def test_a_dismissed_warning_stays_away_for_that_date(workspace: Workspace) -> None:
    _save(workspace)

    actions.dismiss_risk(workspace, RECEIPT)

    assert _shown(workspace).ship_by_risk is None
    assert _shown(workspace).group == "waiting"


def test_the_note_names_the_new_date_and_is_recognised_when_it_is_read_on_etsy(
    workspace: Workspace,
) -> None:
    _save(workspace)
    to = DUE + timedelta(days=5)

    note = actions.buyer_note(workspace, RECEIPT, to, at=SOON)
    assert note is not None
    assert "Hi Kat," in note
    assert "Saturday, December 26" in note

    actions.record_extension(workspace, RECEIPT, to, at=SOON)
    read = SentReport(receipt=RECEIPT, message_id="m1", kind=None, text=note, at=SOON)
    reports.record_sent(workspace, read, now=SOON)

    [sent] = ConversationStore(workspace).load(RECEIPT).sends()
    assert sent.kind == "ship-by-extended"


def test_with_the_message_off_etsys_own_note_goes_out(workspace: Workspace) -> None:
    _save(workspace)
    workspace.settings_file().write_bytes(b"follow_ups:\n  ship_by_extended:\n    send: false\n")

    assert actions.buyer_note(workspace, RECEIPT, DUE + timedelta(days=5), at=SOON) is None
