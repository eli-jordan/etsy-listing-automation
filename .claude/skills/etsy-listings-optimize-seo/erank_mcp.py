"""Calls eRank's official MCP server (https://members.erank.com/mcp) without a model.

The seller signs in once with `login`, which registers this script as an OAuth client,
opens eRank's sign-in page and keeps the refresh token in TOKEN_FILE. After that `call`
refreshes the access token as needed. Every call spends the same daily eRank allowance
as the web app.
"""

from __future__ import annotations

import base64
import hashlib
import http.server
import json
import os
import secrets
import socket
import sys
import time
import urllib.parse
import webbrowser
from pathlib import Path
from typing import Any

import httpx

SERVER = "https://members.erank.com/mcp"
ISSUER = "https://members.erank.com"
SCOPE = "mcp:use"
PORT = 53682
# eRank's firewall refuses 127.0.0.1 and localhost redirects but accepts the IPv6 loopback.
REDIRECT = f"http://[::1]:{PORT}/callback"
PROTOCOL = "2025-06-18"
TOKEN_FILE = Path(
    os.environ.get(
        "ERANK_MCP_TOKEN_FILE", Path.home() / ".config" / "etsy-seo-review" / "erank-oauth.json"
    )
)
LOGIN_TIMEOUT = 300
EXPIRY_MARGIN = 60


class ErankError(RuntimeError):
    pass


def _metadata() -> dict[str, Any]:
    return httpx.get(f"{ISSUER}/.well-known/oauth-authorization-server", timeout=30).json()


def _save(token: dict[str, Any]) -> None:
    TOKEN_FILE.parent.mkdir(parents=True, exist_ok=True)
    TOKEN_FILE.write_text(json.dumps(token, indent=1), encoding="utf8")


def _load() -> dict[str, Any]:
    if not TOKEN_FILE.exists():
        raise ErankError("Not signed in to eRank: run `seo_review.py erank-login` first.")
    return json.loads(TOKEN_FILE.read_text(encoding="utf8"))


def _stamp(token: dict[str, Any], client_id: str) -> dict[str, Any]:
    token["client_id"] = client_id
    token["expires_at"] = time.time() + int(token.get("expires_in", 3600))
    return token


def _register(meta: dict[str, Any]) -> str:
    reply = httpx.post(
        meta["registration_endpoint"],
        json={
            "client_name": "etsy-seo-review",
            "redirect_uris": [REDIRECT],
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "none",
            "scope": SCOPE,
        },
        timeout=30,
    )
    reply.raise_for_status()
    return reply.json()["client_id"]


def _wait_for_code(state: str) -> str:
    found: dict[str, str] = {}

    class Callback(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            query = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(self.path).query))
            if query.get("state") == state:
                found.update(query)
            self.send_response(200)
            self.send_header("content-type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write(b"eRank sign-in finished. You can close this tab.")

        def log_message(self, *_: object) -> None:
            pass

    class Loopback6(http.server.HTTPServer):
        address_family = socket.AF_INET6

    server = Loopback6(("::1", PORT), Callback)
    server.timeout = 5
    deadline = time.time() + LOGIN_TIMEOUT
    while not found and time.time() < deadline:
        server.handle_request()
    server.server_close()
    if "code" not in found:
        raise ErankError(f"No eRank sign-in arrived: {found.get('error') or 'timed out'}")
    return found["code"]


def login() -> None:
    """Register (once), open eRank's sign-in page and store the tokens."""
    meta = _metadata()
    old = json.loads(TOKEN_FILE.read_text(encoding="utf8")) if TOKEN_FILE.exists() else {}
    client_id = old.get("client_id") or _register(meta)
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
    state = secrets.token_urlsafe(16)
    url = (
        meta["authorization_endpoint"]
        + "?"
        + urllib.parse.urlencode(
            {
                "response_type": "code",
                "client_id": client_id,
                "redirect_uri": REDIRECT,
                "scope": SCOPE,
                "state": state,
                "code_challenge": challenge.decode().rstrip("="),
                "code_challenge_method": "S256",
                "resource": SERVER,
            }
        )
    )
    sys.stdout.write(f"Opening eRank sign-in. If no browser opens, visit:\n{url}\n")
    sys.stdout.flush()
    webbrowser.open(url)
    code = _wait_for_code(state)
    reply = httpx.post(
        meta["token_endpoint"],
        data={
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": REDIRECT,
            "client_id": client_id,
            "code_verifier": verifier,
            "resource": SERVER,
        },
        timeout=30,
    )
    reply.raise_for_status()
    _save(_stamp(reply.json(), client_id))
    sys.stdout.write(f"Signed in. Tokens saved to {TOKEN_FILE}\n")


def _access_token() -> str:
    token = _load()
    if time.time() < token.get("expires_at", 0) - EXPIRY_MARGIN:
        return token["access_token"]
    reply = httpx.post(
        _metadata()["token_endpoint"],
        data={
            "grant_type": "refresh_token",
            "refresh_token": token["refresh_token"],
            "client_id": token["client_id"],
            "resource": SERVER,
        },
        timeout=30,
    )
    if reply.is_error:
        raise ErankError("eRank refused the saved sign-in: run `seo_review.py erank-login` again.")
    fresh = reply.json()
    fresh.setdefault("refresh_token", token["refresh_token"])
    _save(_stamp(fresh, token["client_id"]))
    return fresh["access_token"]


def _message(reply: httpx.Response, wanted: int) -> dict[str, Any]:
    if reply.status_code == httpx.codes.UNAUTHORIZED:
        raise ErankError("eRank refused the sign-in: run `seo_review.py erank-login` again.")
    reply.raise_for_status()
    if "text/event-stream" not in reply.headers.get("content-type", ""):
        return reply.json()
    for line in reply.text.splitlines():
        if line.startswith("data:"):
            message = json.loads(line[5:])
            if message.get("id") == wanted:
                return message
    raise ErankError("eRank's reply had no answer to the request.")


class Session:
    """One MCP session. Use as a context manager and call tools on it."""

    def __init__(self) -> None:
        self.http = httpx.Client(timeout=120)
        self.headers = {
            "authorization": f"Bearer {_access_token()}",
            "accept": "application/json, text/event-stream",
            "content-type": "application/json",
        }
        self.next_id = 0

    def __enter__(self) -> Session:
        reply = self._post(
            "initialize",
            {
                "protocolVersion": PROTOCOL,
                "capabilities": {},
                "clientInfo": {"name": "etsy-seo-review", "version": "1"},
            },
        )
        if session := reply.headers.get("mcp-session-id"):
            self.headers["mcp-session-id"] = session
        self.headers["mcp-protocol-version"] = PROTOCOL
        _message(reply, self.next_id)
        self.http.post(
            SERVER,
            headers=self.headers,
            json={
                "jsonrpc": "2.0",
                "method": "notifications/initialized",
            },
        )
        return self

    def __exit__(self, *_: object) -> None:
        self.http.close()

    def _post(self, method: str, params: dict[str, Any]) -> httpx.Response:
        self.next_id += 1
        body = {"jsonrpc": "2.0", "id": self.next_id, "method": method, "params": params}
        return self.http.post(SERVER, headers=self.headers, json=body)

    def call(self, tool: str, arguments: dict[str, Any]) -> Any:
        """Run one eRank tool and return its decoded JSON result."""
        message = _message(
            self._post("tools/call", {"name": tool, "arguments": arguments}), self.next_id
        )
        if "error" in message:
            raise ErankError(f"{tool}: {message['error'].get('message')}")
        result = message["result"]
        text = "".join(c.get("text", "") for c in result.get("content", []))
        if result.get("isError"):
            raise ErankError(f"{tool}: {text}")
        if result.get("structuredContent") is not None:
            return result["structuredContent"]
        return json.loads(text) if text else None
