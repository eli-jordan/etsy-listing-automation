"""A shop's reviews: which orders the buyer has already reviewed, so a follow-up never asks
twice. ``getReviewsByShop`` needs only the app key."""

from __future__ import annotations

from typing import Any, Protocol

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.clients.etsy.transport import Transport, results_of

REVIEWS_PAGE_SIZE = 100
"""Etsy's ceiling on ``limit``."""


class ShopReview(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    transaction_id: int
    listing_id: int | None = None
    rating: int
    review: str | None = None
    created_timestamp: int | None = None


class EtsyReviewClient(Protocol):
    def reviews_since(self, shop_id: int, since: int) -> list[ShopReview]:
        """Every review created at or after ``since`` (epoch seconds)."""
        ...


class HttpEtsyReviewClient:
    def __init__(self, transport: Transport, *, page_size: int = REVIEWS_PAGE_SIZE) -> None:
        self._transport = transport
        self._page_size = page_size

    def reviews_since(self, shop_id: int, since: int) -> list[ShopReview]:
        found: list[ShopReview] = []
        offset = 0
        while True:
            body: Any = self._transport.get(
                f"/v3/application/shops/{shop_id}/reviews",
                params={"min_created": since, "limit": self._page_size, "offset": offset},
            ).json()
            rows = results_of(body)
            found.extend(ShopReview.model_validate(row) for row in rows)
            offset += len(rows)
            total = body.get("count") if isinstance(body, dict) else None
            if len(rows) < self._page_size or not isinstance(total, int) or offset >= total:
                return found
