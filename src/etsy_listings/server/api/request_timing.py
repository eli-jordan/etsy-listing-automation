"""Records every request, and gives the browser the trace id that ties its own timing to it."""

from __future__ import annotations

import re
from typing import Final

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from etsy_listings.core.browser_extension import EXTENSION_ORIGIN
from etsy_listings.core.telemetry import Device, Span, active, span

VIEW_HEADER: Final = "X-Page-View"
"""``<session>.<view>``, on the web UI's own calls. An ``<img>`` can't carry it: its request is
tied to a page view by the trace id the browser reports back from ``Server-Timing``."""
REPORT_PATH: Final = "/api/telemetry"
EVENT_STREAM: Final = "text/event-stream"
_VIEW = re.compile(r"([A-Za-z0-9-]{1,40})\.[A-Za-z0-9-]{1,40}")
_PHONE = re.compile(r"iPhone|iPod|Android.*Mobile")


def session_of(view_id: str) -> str | None:
    match = _VIEW.fullmatch(view_id)
    return match[1] if match else None


def device_of(headers: Headers) -> Device:
    if headers.get("origin") == EXTENSION_ORIGIN:
        return "extension"
    agent = headers.get("user-agent", "")
    if _PHONE.search(agent):
        return "phone"
    return "desktop" if agent.startswith("Mozilla/") else "other"


class RequestTiming:
    """Plain ASGI: Starlette's ``BaseHTTPMiddleware`` adds a task and a queue per response.
    Added last, so it is outermost and times and weighs what is really sent."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self._running = 0

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or active() is None or scope["path"] == REPORT_PATH:
            await self.app(scope, receive, send)
            return
        self._running += 1
        try:
            with span("request", "", concurrent=self._running) as request:
                _identify(request, Headers(scope=scope))
                try:
                    await self.app(scope, receive, _Response(request, scope, send))
                finally:
                    # A crash is answered outside this middleware, so `_Response` sees nothing.
                    request.name = _name(scope)
        finally:
            self._running -= 1


class _Response:
    def __init__(self, request: Span, scope: Scope, send: Send) -> None:
        self._request = request
        self._scope = scope
        self._send = send
        self._bytes = 0

    async def __call__(self, message: Message) -> None:
        if message["type"] == "http.response.start":
            self._started(message)
        elif message["type"] == "http.response.body":
            self._bytes += len(message.get("body", b""))
        await self._send(message)
        if message["type"] == "http.response.body" and not message.get("more_body", False):
            self._request.attributes["bytes"] = self._bytes
            self._request.finish()

    def _started(self, message: Message) -> None:
        request, elapsed = self._request, round(self._request.elapsed_ms(), 1)
        request.name = _name(self._scope)
        request.attributes |= {"status": message["status"], "first_byte_ms": elapsed}
        if (name := self._scope.get("path_params", {}).get("name")) is not None:
            request.attributes["subject"] = name
        headers = MutableHeaders(scope=message)
        headers.append("Server-Timing", f'app;dur={elapsed}, trace;desc="{request.trace_id}"')
        if headers.get("content-type", "").startswith(EVENT_STREAM):
            # An event stream lasts as long as its page: what counts is how soon it opened.
            request.attributes["stream"] = 1
            request.finish()


def _identify(request: Span, headers: Headers) -> None:
    request.device = device_of(headers)
    view = headers.get(VIEW_HEADER)
    if view is not None and (session := session_of(view)) is not None:
        request.session_id, request.view_id = session, view


def _name(scope: Scope) -> str:
    """The method and the route's pattern, which names no listing, order or file."""
    route = scope.get("route")
    if route is not None:
        return f"{scope['method']} {route.path}"
    path = "/assets" if scope["path"].startswith("/assets/") else "(no route)"
    return f"{scope['method']} {path}"
