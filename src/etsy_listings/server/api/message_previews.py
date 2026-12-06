"""A message filled for a preview, as the Buyer messages and Follow-up messages tabs show it."""

from __future__ import annotations

from pydantic import BaseModel

from etsy_listings.core.application.buyer_messages import Filled


class FilledSegment(BaseModel):
    text: str
    placeholder: str | None
    """The placeholder this text filled; ``None`` for the message's own words."""


class MessagePreview(BaseModel):
    lines: list[list[FilledSegment]]
    dropped: int
    """Lines left out because a placeholder on them had no value for this order."""


def message_preview(filled: Filled) -> MessagePreview:
    return MessagePreview(
        lines=[
            [FilledSegment(text=s.text, placeholder=s.placeholder) for s in line]
            for line in filled.lines
        ],
        dropped=filled.dropped,
    )
