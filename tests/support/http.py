"""Transports wired to a mock handler, for the contract layer.

Every contract file was building the same three-line stack -- a
``MockTransport`` inside an ``httpx.Client`` inside the client under test --
and each got the retry stubbing subtly differently. Once both halves of the
client share one :class:`Transport`, so should the way a test stands one up.

``sleep`` is always stubbed. These tests are about decoding a response, and a
5xx on a GET is retryable, so a real sleep spends the policy's full
backoff -- seconds of nothing -- before an assertion that never needed to
wait.
"""

from __future__ import annotations

import json
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl

import httpx

from etsy_listings.core.clients.etsy.transport import BASE_URL as ETSY_BASE_URL
from etsy_listings.core.clients.etsy.transport import OAuthClient
from etsy_listings.core.clients.etsy.transport import Timing as EtsyTiming
from etsy_listings.core.clients.etsy.transport import Transport as EtsyTransport
from etsy_listings.core.clients.printify import BASE_URL, Transport
from etsy_listings.core.clients.retry import DEFAULT_POLICY, RetryPolicy
from etsy_listings.core.config.secrets import EtsyAppKey

Handler = Callable[[httpx.Request], httpx.Response]

RESPONSES = Path(__file__).resolve().parents[1] / "fixtures" / "responses"


def recorded(name: str) -> Any:
    """A real response copied into ``tests/fixtures/responses/<name>.json``."""
    return json.loads((RESPONSES / f"{name}.json").read_text(encoding="utf-8"))


INSTANT = RetryPolicy(attempts=2, base_delay=0.0, max_delay=0.0, jitter=0.0)
"""Two attempts, no backoff -- for the tests that count attempts rather than
ride one out."""


def transport(
    handler: Handler,
    *,
    token: str | Callable[[], str] = "test-token",
    policy: RetryPolicy = DEFAULT_POLICY,
) -> Transport:
    """A transport that answers from ``handler`` and never sleeps."""
    return Transport(
        token,
        client=httpx.Client(transport=httpx.MockTransport(handler), base_url=BASE_URL),
        policy=policy,
        sleep=lambda _: None,
    )


def always(response: httpx.Response) -> Handler:
    """A handler that answers every request the same way."""
    return lambda _: response


def etsy_transport(
    handler: Handler,
    *,
    app_key: EtsyAppKey = EtsyAppKey("test-keystring", "test-secret"),
    bearer: Callable[[], str] | None = lambda: "12345678.test-access",
    policy: RetryPolicy = DEFAULT_POLICY,
) -> EtsyTransport:
    """The same stack for Etsy. ``bearer=None`` is the unauthenticated case --
    a ping, which is the one call `auth` makes before a token exists."""
    return EtsyTransport(
        app_key,
        bearer=bearer,
        client=httpx.Client(transport=httpx.MockTransport(handler), base_url=ETSY_BASE_URL),
        policy=policy,
        timing=EtsyTiming(sleep=lambda _: None),
    )


def etsy_oauth_client(
    handler: Handler,
    *,
    keystring: str = "test-keystring",
    policy: RetryPolicy = DEFAULT_POLICY,
) -> OAuthClient:
    """The token endpoint, which carries no credentials of its own -- no base
    URL either, since it is the one absolute URL in the client."""
    return OAuthClient(
        keystring,
        client=httpx.Client(transport=httpx.MockTransport(handler)),
        policy=policy,
        sleep=lambda _: None,
    )


Reply = httpx.Response | Handler | BaseException | Any
"""What a :class:`Recorder` answers: a response, a handler, an exception the transport
raises, or a JSON body for a 200."""


class Recorder:
    """A handler that keeps every request it is sent and answers each with the next of
    ``replies``, the last repeating. Its properties read the latest request; ``requests``
    holds them all."""

    def __init__(self, *replies: Reply) -> None:
        self.replies: Sequence[Reply] = replies or ({},)
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        request.read()
        self.requests.append(request)
        reply = self.replies[min(len(self.requests), len(self.replies)) - 1]
        if isinstance(reply, BaseException):
            raise reply
        if isinstance(reply, httpx.Response):
            return httpx.Response(reply.status_code, headers=reply.headers, content=reply.content)
        if callable(reply):
            return reply(request)
        return httpx.Response(200, json=reply)

    @property
    def calls(self) -> int:
        return len(self.requests)

    @property
    def last(self) -> httpx.Request:
        assert self.requests, "no request was sent"
        return self.requests[-1]

    @property
    def method(self) -> str:
        return self.last.method

    @property
    def path(self) -> str:
        return self.last.url.path

    @property
    def params(self) -> httpx.QueryParams:
        return self.last.url.params

    @property
    def headers(self) -> httpx.Headers:
        return self.last.headers

    @property
    def content_type(self) -> str:
        return self.last.headers.get("content-type", "")

    @property
    def body(self) -> Any:
        return request_body(self.last)

    @property
    def files(self) -> dict[str, tuple[str, str, bytes]]:
        """The latest multipart body's files: name -> (filename, content type, bytes)."""
        return {name: value for name, value in _parts(self.last) if isinstance(value, tuple)}


def request_body(request: httpx.Request) -> Any:
    """A body decoded by its content type: JSON, form fields, or a multipart body's
    non-file fields. Anything else is its text."""
    content, kind = request.content, request.headers.get("content-type", "")
    if kind.startswith("application/json"):
        return json.loads(content)
    if kind.startswith("application/x-www-form-urlencoded"):
        return dict(parse_qsl(content.decode(), keep_blank_values=True))
    if kind.startswith("multipart/form-data"):
        return {name: value for name, value in _parts(request) if isinstance(value, str)}
    return content.decode()


def _parts(request: httpx.Request) -> list[tuple[str, str | tuple[str, str, bytes]]]:
    boundary = request.headers["content-type"].split("boundary=")[1].encode()
    parts: list[tuple[str, str | tuple[str, str, bytes]]] = []
    for part in request.content.split(b"--" + boundary):
        if b'name="' not in part:
            continue
        head, body = part.split(b"\r\n\r\n", 1)
        value = body.rsplit(b"\r\n", 1)[0]
        name = head.split(b'name="')[1].split(b'"')[0].decode()
        if b"filename=" not in head:
            parts.append((name, value.decode()))
            continue
        filename = head.split(b'filename="')[1].split(b'"')[0].decode()
        content_type = head.split(b"Content-Type: ")[1].split(b"\r\n")[0].decode()
        parts.append((name, (filename, content_type, value)))
    return parts
