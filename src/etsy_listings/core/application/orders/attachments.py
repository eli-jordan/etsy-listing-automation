"""Photos the buyer attaches to their Etsy messages, which the Chrome extension downloads and
posts (design.md, *Order states*: ``needs_photo → (new photo captured) → generating``).

An order that needs a clearer photo takes the attachment as its photo: the old one stays on
disk and in the timeline, the photo check runs again, and generation follows when it passes.
On any other order the photo is only recorded on the timeline.
"""

from __future__ import annotations

import io
from datetime import datetime
from typing import Final

from PIL import Image, UnidentifiedImageError
from pydantic import JsonValue

from etsy_listings.core.application.orders.design_runs import request_run
from etsy_listings.core.errors import MissingError, RefusedError
from etsy_listings.core.orders.model import Event, Order, new_event
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

_SUFFIXES: Final = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp", "GIF": ".gif"}
REPLACED: Final = "The buyer sent a new photo in Etsy Messages; the photo check runs again."
RECORDED: Final = "The buyer sent a photo in Etsy Messages."


class NotAnImageError(RefusedError):
    def __init__(self) -> None:
        super().__init__("the attachment is not an image the app can read")


class AttachmentMessageMissingError(MissingError):
    def __init__(self, receipt: int, message: str) -> None:
        super().__init__(f"order {receipt} has no buyer message {message!r} with that attachment")


def wanted(events: list[Event]) -> list[tuple[str, str]]:
    """``(message id, url)`` of each attachment a buyer message names that isn't saved yet."""
    saved = {
        (e.payload.get("message"), e.payload.get("attachment")) for e in events if e.kind == "app"
    }
    return [pair for event in events for pair in _attached(event) if pair not in saved]


def _attached(event: Event) -> list[tuple[str, str]]:
    urls = event.payload.get("attachments") if event.kind == "buyer_message" else None
    message = str(event.payload.get("message_id"))
    return (
        [(message, url) for url in urls or [] if isinstance(url, str)]
        if isinstance(urls, list)
        else []
    )


def save_attachment(  # noqa: PLR0913 -- the order, the message, the photo and when
    workspace: Workspace,
    receipt: int,
    *,
    message: str,
    url: str,
    image: bytes,
    at: datetime,
) -> Order:
    """Save one attachment, once per message and URL."""
    suffix = _suffix(image)
    store = OrderStore(workspace)
    with store.lock(receipt):
        order = store.require(receipt)
        events = store.events(receipt)
        if (message, url) not in wanted(events):
            if _saved(events, message, url):
                return order
            raise AttachmentMessageMissingError(receipt, message)
        folder = workspace.order_dir(receipt) / layout.ORDER_PHOTO_DIR
        folder.mkdir(parents=True, exist_ok=True)
        number = 1 + sum(1 for path in folder.glob("message-*") if path.is_file())
        name = f"message-{number}{suffix}"
        (folder / name).write_bytes(image)
        photo = f"{layout.ORDER_PHOTO_DIR}/{name}"
        payload: dict[str, JsonValue] = {"message": message, "attachment": url, "photo": photo}
        if order.status != "needs_photo":
            store.append(receipt, new_event("app", at, note=RECORDED, **payload))
            return order
        question = _photo_question(order)
        replaced = order.answers.get(question)
        answers = {**order.answers, question: photo}
        store.update(receipt, lambda o: o.model_copy(update={"answers": answers}))
        store.append(receipt, new_event("app", at, note=REPLACED, replaced=replaced, **payload))
        request_run(workspace, receipt, job="photo-check", at=at)
        return store.require(receipt)


def _saved(events: list[Event], message: str, url: str) -> bool:
    return any(
        e.kind == "app"
        and e.payload.get("message") == message
        and e.payload.get("attachment") == url
        for e in events
    )


def _photo_question(order: Order) -> str:
    """The answer that names a photo in the order folder; ``photo`` when none does yet."""
    prefix = f"{layout.ORDER_PHOTO_DIR}/"
    return next((qid for qid, value in order.answers.items() if value.startswith(prefix)), "photo")


def _suffix(image: bytes) -> str:
    try:
        with Image.open(io.BytesIO(image)) as probe:
            kind = probe.format
            probe.verify()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise NotAnImageError from exc
    suffix = _SUFFIXES.get(kind or "")
    if suffix is None:
        raise NotAnImageError
    return suffix
