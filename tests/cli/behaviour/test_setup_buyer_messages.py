"""`setup` ships the shop's default buyer message templates into
``common-copy/`` (customizable designs plan, PR 1), and never replaces one the
seller has edited."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.cli.setup import run_setup
from etsy_listings.core.application.buyer_messages import default_template_text
from etsy_listings.core.clients.printify.fakes import FakePrintifyClient
from etsy_listings.core.clients.printify.models import Shop
from etsy_listings.core.config.custom_designs import BUYER_MESSAGE_KINDS
from etsy_listings.core.config.secrets import PRINTIFY_TOKEN_VAR

HAPPY_PATH = {
    "token": "printify-token-abc",
    "currency": "NOK",
    "print provider": "",
    "print-on-demand defaults": True,
    "shipping profile": "",
    "production partner": "",
}


@pytest.fixture(autouse=True)
def _no_ambient_token(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(PRINTIFY_TOKEN_VAR, raising=False)


def _setup(root: Path, scripted) -> None:
    scripted(HAPPY_PATH)
    run_setup(
        root,
        client_factory=lambda _token: FakePrintifyClient([Shop(id=1, title="Store")]),
        etsy_access=lambda _root: None,
    )


def test_a_fresh_workspace_gets_every_buyer_message_template(tmp_path: Path, scripted) -> None:
    _setup(tmp_path, scripted)

    for kind in BUYER_MESSAGE_KINDS:
        path = tmp_path / "common-copy" / "buyer_messages" / f"default-{kind}.md"
        assert path.read_bytes() == default_template_text(kind).encode("utf-8")


def test_a_re_run_keeps_an_edited_template(tmp_path: Path, scripted) -> None:
    edited = tmp_path / "common-copy" / "buyer_messages" / "default-proof.md"
    edited.parent.mkdir(parents=True)
    edited.write_bytes(b"the seller's own words")

    _setup(tmp_path, scripted)

    assert edited.read_bytes() == b"the seller's own words"
