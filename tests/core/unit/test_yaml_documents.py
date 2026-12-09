"""``with_leaves``: a copy of a document with each dotted key set."""

from __future__ import annotations

from typing import Any

import pytest

from etsy_listings.core.application.yaml_documents import with_leaves


@pytest.mark.parametrize(
    ("document", "leaves", "expected"),
    [
        (
            {"batch_ai": {"concurrency": 2, "other": 1}},
            {"batch_ai.concurrency": 3},
            {"batch_ai": {"concurrency": 3, "other": 1}},
        ),
        ({}, {"a.b.c": 1}, {"a": {"b": {"c": 1}}}),
        ({"a": "scalar", "kept": True}, {"a.b": 1}, {"a": {"b": 1}, "kept": True}),
        ({}, {"top": 1}, {"top": 1}),
        ({"a": {"b": 1}}, {"a.b": None}, {"a": {"b": None}}),
    ],
    ids=["existing-parent", "missing-parents", "non-mapping-parent", "no-dots", "none-is-a-value"],
)
def test_each_dotted_key_is_set_in_a_copy(
    document: dict[str, Any], leaves: dict[str, object], expected: dict[str, Any]
) -> None:
    before = repr(document)

    assert with_leaves(document, leaves) == expected
    assert repr(document) == before, "the document read from the file is never changed"


def test_none_removes_a_key_when_asked() -> None:
    assert with_leaves({"a": {"b": 1, "c": 2}}, {"a.b": None}, none_removes=True) == {"a": {"c": 2}}
