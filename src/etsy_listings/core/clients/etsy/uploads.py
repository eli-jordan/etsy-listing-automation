"""A buyer's personalization upload, from the public URL its receipt gives.

Spike 1: each photo slot's ``formatted_value`` is an ``i.etsystatic.com`` URL
that downloads with no OAuth and no API key, as a JPEG whatever was uploaded.
"""

from __future__ import annotations

from urllib.parse import urlsplit

import httpx

UPLOAD_HOST = "i.etsystatic.com"

TIMEOUT_SECONDS = 30.0
"""A failed download leaves the receipt to the next intake run, so it is not retried here."""


class UploadUrlError(ValueError):
    """A receipt named an upload somewhere other than Etsy's upload host."""


def fetch_upload(url: str, *, client: httpx.Client | None = None) -> bytes:
    """The upload's bytes. Only ``https://i.etsystatic.com`` is fetched: the URL comes
    from a receipt, and nothing else is fetched on its say-so."""
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.hostname != UPLOAD_HOST:
        raise UploadUrlError(f"not an Etsy upload URL: {url!r}")
    if client is None:
        with httpx.Client(timeout=TIMEOUT_SECONDS) as owned:
            return _get(owned, url)
    return _get(client, url)


def _get(client: httpx.Client, url: str) -> bytes:
    response = client.get(url)
    response.raise_for_status()
    return response.content
