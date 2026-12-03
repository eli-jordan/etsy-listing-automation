"""A buyer's upload downloads from its public ``i.etsystatic.com`` URL with no
credentials (spike 1), through real ``httpx`` with a mock transport."""

from __future__ import annotations

import httpx
import pytest

from etsy_listings.core.clients.etsy.uploads import UploadUrlError, fetch_upload

UPLOAD = (
    "https://i.etsystatic.com/ipf/0a0a0a/9000000001/ipf_fullxfull.9000000001_test0001.jpg?version=0"
)


def _client(handler: httpx.MockTransport) -> httpx.Client:
    return httpx.Client(transport=handler)


def test_an_upload_downloads_without_credentials() -> None:
    seen: list[httpx.Request] = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, content=b"\xff\xd8jpeg", headers={"content-type": "image/jpeg"})

    data = fetch_upload(UPLOAD, client=_client(httpx.MockTransport(answer)))

    assert data == b"\xff\xd8jpeg"
    assert str(seen[0].url) == UPLOAD
    assert "authorization" not in seen[0].headers
    assert "x-api-key" not in seen[0].headers


def test_a_missing_upload_is_an_error() -> None:
    client = _client(httpx.MockTransport(lambda _: httpx.Response(404)))

    with pytest.raises(httpx.HTTPStatusError):
        fetch_upload(UPLOAD, client=client)


@pytest.mark.parametrize(
    "url",
    [
        "http://i.etsystatic.com/ipf/a.jpg",
        "https://example.com/ipf/a.jpg",
        "https://i.etsystatic.com.example.com/a.jpg",
        "file:///C:/Windows/win.ini",
    ],
)
def test_only_etsy_s_upload_host_over_https_is_fetched(url: str) -> None:
    """The URL comes from a receipt; nothing else is fetched on its say-so."""
    client = _client(httpx.MockTransport(lambda _: pytest.fail("fetched")))

    with pytest.raises(UploadUrlError):
        fetch_upload(url, client=client)
