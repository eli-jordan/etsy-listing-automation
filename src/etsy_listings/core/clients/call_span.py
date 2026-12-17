"""Times a call to Etsy or Printify, its retries and its waits for the rate limiter included."""

from __future__ import annotations

import re

from etsy_listings.core.telemetry import Span, span

_ID = re.compile(r"(?<=/)(?:\d+|[0-9a-f]{24})(?=[/.]|$)")


def call_span(service: str, method: str, path: str) -> Span:
    """Named by the endpoint: ``etsy GET /listings/{id}``, without the query."""
    return span("call", f"{service} {method} {_ID.sub('{id}', path.partition('?')[0])}")
