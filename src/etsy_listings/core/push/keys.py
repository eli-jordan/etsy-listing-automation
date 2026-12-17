"""The server's VAPID key pair, made on first use and kept in ``state.db`` (ADR-0076)."""

from __future__ import annotations

import base64
import json
from dataclasses import dataclass

from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid, Vapid01

from etsy_listings.core.workspace.sqlite import WorkspaceDb, state_db
from etsy_listings.core.workspace.workspace import Workspace

KEY_FILE = "vapid.json"


@dataclass(frozen=True)
class VapidKeys:
    private: Vapid01
    public_key: str
    """base64url of the uncompressed P-256 point, unpadded: ``PushManager.subscribe``'s
    ``applicationServerKey``."""


def vapid_keys(workspace: Workspace) -> VapidKeys:
    """Losing the key orphans every subscription, so it is made only when absent."""
    document = _load_or_create_key(state_db(workspace))
    private = Vapid.from_pem(document["private_key"].encode("ascii"))
    point = private.public_key.public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    return VapidKeys(private, base64.urlsafe_b64encode(point).rstrip(b"=").decode("ascii"))


def _load_or_create_key(db: WorkspaceDb) -> dict[str, str]:
    with db.read() as conn:
        row = conn.execute("SELECT payload_json FROM push_keys WHERE id = 1").fetchone()
    if row is not None:
        return _decode_key(str(row[0]))
    with db.write() as conn:
        row = conn.execute("SELECT payload_json FROM push_keys WHERE id = 1").fetchone()
        if row is not None:
            return _decode_key(str(row[0]))
        fresh = Vapid()
        fresh.generate_keys()
        document = {"private_key": fresh.private_pem().decode("ascii")}
        conn.execute(
            "INSERT INTO push_keys (id, payload_json) VALUES (1, ?)",
            (json.dumps(document),),
        )
        return document


def _decode_key(raw: str) -> dict[str, str]:
    parsed = json.loads(raw)
    return {"private_key": str(parsed["private_key"])}
