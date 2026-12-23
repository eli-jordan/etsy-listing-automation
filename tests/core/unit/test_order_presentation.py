"""What ``present`` offers, against the rule it must keep: every control it offers is one the
transition table allows. The words each status reads with are
``tests/core/golden/test_presentation_copy.py``'s golden."""

from __future__ import annotations

import re
from datetime import timedelta

import pytest

from etsy_listings.core.orders import (
    STATUSES,
    BlockCause,
    BlockedReason,
    CustomPart,
    ProofSent,
    Status,
    Version,
    transitions,
)
from etsy_listings.core.orders.presentation import STAGES, Presentation, present

from tests.support.orders import LENA, PRESENTED_AT, SETTINGS, custom_part


def test_the_stages_are_the_order_page_s_five() -> None:
    """The golden pins each status's stage as an index into these."""
    assert STAGES == ("Photo", "Proof", "Buyer approval", "Printing", "Shipped")


_SENDS: dict[str | None, str] = {
    "proof": "proof_sent",
    "revised-proof": "proof_sent",
    "extra-revised-proof": "proof_sent",
    "reminder": "reminder_sent",
    None: "question_answered",
}
"""What the Next card's Etsy button moves once the extension sees it sent; the other messages
(photo request, price, printing notice) move nothing."""


def _offered(shown: Presentation) -> set[str]:
    """The transition-table rules each control ``present`` offers would run."""
    card, tools = shown.next, shown.tools
    rules: set[str] = set()
    primary = card.primary
    if primary is not None and primary.does == "retry":
        rules.add("retried")
    if primary is not None and primary.does == "etsy" and primary.message in _SENDS:
        rules.add(_SENDS[primary.message])
    if card.make_anyway:
        rules.add("run_requested edit")
    if card.print_file is not None and card.print_file.problems:
        rules.add("print_anyway")
    rules |= {"run_requested edit"} if tools.can_edit else set()
    rules |= {"run_requested generate"} if tools.can_generate else set()
    return rules


def _blocked(cause: BlockCause, resume: Status, problems: list[str] | None = None) -> CustomPart:
    reason = BlockedReason(
        cause=cause, detail="It stopped.", resume=resume, problems=problems or []
    )
    return custom_part("blocked", blocked_reason=reason)


def _version(version: str, *, hours: float) -> Version:
    return Version(id=version, model="gpt-image-2", made_at=PRESENTED_AT + timedelta(hours=hours))


_SENT_V1 = {
    "versions": [
        Version(id="v1", model="gpt-image-2", made_at=PRESENTED_AT, role="sent"),
        _version("v2", hours=1),
    ],
    "current_version": "v2",
    "proofs_sent": [ProofSent(at=PRESENTED_AT, version="v1")],
}

_EVERY_ORDER: list[CustomPart] = [
    *(custom_part(status) for status in STATUSES if status != "blocked"),
    *(custom_part(status, **_SENT_V1) for status in ("awaiting_review", "proof_ready")),
    custom_part("extra_revision_requested", revisions_used=3),
    _blocked("t3_not_running", "generating"),
    _blocked("run_failed", "photo_check"),
    _blocked("provider", "generating"),
    _blocked("print_file", "approved"),
    _blocked("print_file", "approved", ["Too small."]),
    _blocked("printify", "finishing"),
]


@pytest.mark.parametrize("order", _EVERY_ORDER, ids=lambda o: o.status)
def test_every_action_present_offers_is_one_the_transition_table_allows(order: CustomPart) -> None:
    shown = present(order, SETTINGS, shop_currency="USD", shared=LENA)

    refused = {rule for rule in _offered(shown) if not transitions.allows(order, rule)}

    assert refused == set()
    assert all(
        tool.tool != "design" or shown.tools.can_edit or shown.tools.can_generate
        for tool in shown.next.secondary
    )
    assert all(
        tool.tool != "mockup" or shown.tools.mockup_lock is None for tool in shown.next.secondary
    )


def _choosing(order: CustomPart, buyer: str | None = "Hannah") -> Presentation:
    shared = LENA.model_copy(update={"buyer_first_name": buyer})
    return present(order, SETTINGS, shop_currency="USD", shared=shared)


_CANDIDATES = {**_SENT_V1, "proofs_sent": []}


def _button(shown: Presentation) -> str | None:
    return shown.next.primary.label if shown.next.primary else None


def test_the_button_names_the_candidate_that_goes_and_who_it_goes_to() -> None:
    shown = _choosing(custom_part("awaiting_review", **_CANDIDATES))

    assert shown.send_labels == {
        "v1": "Send Candidate A to Hannah",
        "v2": "Send Candidate B to Hannah",
    }
    assert _button(shown) == "Send Candidate B to Hannah"


def test_the_button_names_the_revision_that_goes() -> None:
    shown = _choosing(custom_part("proof_ready", **_SENT_V1))

    assert shown.send_labels == {
        "v1": "Send Revision 0 to Hannah",
        "v2": "Send Revision 1 to Hannah",
    }
    assert _button(shown) == "Send Revision 1 to Hannah"
    assert shown.review_labels == {"v1": "Review Revision 0", "v2": "Review Revision 1"}


@pytest.mark.parametrize("sent", range(4))
def test_a_revision_goes_by_its_own_name_alone(sent: int) -> None:
    """One change request can get two versions, so the revisions sent count something else."""
    versions = [*_SENT_V1["versions"], _version("v3", hours=2)]
    changed = _SENT_V1 | {"versions": versions, "current_version": "v3", "revisions_used": sent}
    shown = _choosing(custom_part("awaiting_review", **changed))

    said = [shown.next.title, shown.next.body, _button(shown), shown.tools.revision_line]
    assert re.findall(r"[Rr]evision \d+", " ".join(map(str, said))) == ["Revision 2"]


def test_the_button_of_a_buyer_with_no_known_name_still_says_who() -> None:
    shown = _choosing(custom_part("awaiting_review", **_CANDIDATES), buyer=None)

    assert _button(shown) == "Send Candidate B to the buyer"


def test_one_version_leaves_nothing_to_choose() -> None:
    shown = _choosing(
        custom_part("awaiting_review", **(_CANDIDATES | {"versions": _SENT_V1["versions"][1:]}))
    )

    assert shown.send_labels == {}
    assert shown.review_labels == {}
    assert _button(shown) == "Send proof for approval"


def test_no_version_picked_names_none() -> None:
    shown = _choosing(custom_part("awaiting_review", **(_CANDIDATES | {"current_version": None})))

    assert set(shown.send_labels) == {"v1", "v2"}
    assert _button(shown) == "Send proof for approval"


@pytest.mark.parametrize("order", _EVERY_ORDER, ids=lambda o: o.status)
def test_only_an_order_whose_version_can_be_picked_names_them(order: CustomPart) -> None:
    several = order.model_copy(update={"versions": _SENT_V1["versions"]})

    shown = _choosing(several)

    assert bool(shown.send_labels) == shown.tools.can_pick
