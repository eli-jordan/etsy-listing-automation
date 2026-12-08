"""The server's VAPID key pair, made on first use and kept in ``.state/push/vapid.json``."""

from __future__ import annotations

import base64
import json
import threading
from dataclasses import dataclass

from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid, Vapid01

from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

KEY_FILE = "vapid.json"
_making = threading.Lock()


@dataclass(frozen=True)
class VapidKeys:
    private: Vapid01
    public_key: str
    """base64url of the uncompressed P-256 point, unpadded: ``PushManager.subscribe``'s
    ``applicationServerKey``."""


def vapid_keys(workspace: Workspace) -> VapidKeys:
    """Losing the file orphans every subscription, so it is made only when absent."""
    path = workspace.push_dir() / KEY_FILE
    with _making:
        if not path.is_file():
            fresh = Vapid()
            fresh.generate_keys()
            write_json_atomic(path, {"private_key": fresh.private_pem().decode("ascii")})
        document = json.loads(read_bytes_retrying(path))
    private = Vapid.from_pem(document["private_key"].encode("ascii"))
    point = private.public_key.public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    return VapidKeys(private, base64.urlsafe_b64encode(point).rstrip(b"=").decode("ascii"))
