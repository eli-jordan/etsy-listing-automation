"""The custom-order cassettes carry no buyer's data (plan P4).

They come from a real order, so every buyer field must hold the placeholder
the cassettes were built with. This checks for the placeholders rather than
searching for the real values, which would put those values in the repo.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from tests.support.etsy_cassettes import CASSETTES, cassette

PLACEHOLDERS = {
    "buyer_user_id": 1000000001,
    "name": "Test Buyer",
    "first_line": "1 Example Street",
    "second_line": "Apt 2",
    "city": "Springfield",
    "zip": "07000-0001",
    "formatted_address": (
        "Test Buyer\n1 Example Street\nApt 2\nSPRINGFIELD, NJ 07000-0001\nUnited States"
    ),
}
"""Fields that hold buyer data wherever they appear in a receipt."""

PLACEHOLDER_PHOTO = re.compile(
    r"^https://i\.etsystatic\.com/ipf/0([ab])0(?:\1)0(?:\1)/(9000000\d{3})"
    r"/ipf_fullxfull\.\2_test\d{4}\.jpg\?version=0$"
)
PLACEHOLDER_TEXT_ANSWER = "Biscuit"
PERSONALIZATION = 54


def _objects(value: Any) -> Iterator[dict[str, Any]]:
    if isinstance(value, dict):
        yield value
        for item in value.values():
            yield from _objects(item)
    elif isinstance(value, list):
        for item in value:
            yield from _objects(item)


def _strings(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict | list):
        for item in value.values() if isinstance(value, dict) else value:
            yield from _strings(item)


def _assert_receipt_placeholders(name: str, receipt: dict[str, Any]) -> None:
    for field, placeholder in PLACEHOLDERS.items():
        assert receipt.get(field, placeholder) == placeholder, (name, field)
    assert receipt.get("buyer_email") is None, name


CASSETTE_FILES = sorted(path.name for path in CASSETTES.glob("*.json"))


@pytest.mark.parametrize("name", CASSETTE_FILES)
def test_buyer_fields_hold_placeholders(name: str) -> None:
    for obj in _objects(cassette(name)):
        if "receipt_id" in obj and "status" in obj:
            _assert_receipt_placeholders(name, obj)
        if "buyer_user_id" in obj:
            assert obj["buyer_user_id"] == PLACEHOLDERS["buyer_user_id"], name
        if obj.get("seller_email") is not None:
            assert obj["seller_email"].endswith("@example.test"), name


@pytest.mark.parametrize("name", CASSETTE_FILES)
def test_answers_are_placeholders(name: str) -> None:
    for obj in _objects(cassette(name)):
        if obj.get("property_id") == PERSONALIZATION and "formatted_value" in obj:
            value = obj["formatted_value"]
            if obj.get("mime_type") is None:
                assert value == PLACEHOLDER_TEXT_ANSWER, name
            else:
                assert PLACEHOLDER_PHOTO.match(value), name


@pytest.mark.parametrize("name", CASSETTE_FILES)
def test_photo_urls_are_placeholders(name: str) -> None:
    for text in _strings(cassette(name)):
        if "i.etsystatic.com/ipf/" in text:
            assert PLACEHOLDER_PHOTO.match(text), name


def test_every_cassette_is_checked() -> None:
    assert len(CASSETTE_FILES) == len(list(Path(CASSETTES).iterdir()))
    assert "receipt-paid.json" in CASSETTE_FILES
