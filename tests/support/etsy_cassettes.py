"""Recorded Etsy responses for the custom-order endpoints (plan P4).

Each file under ``tests/fixtures/etsy/custom-orders/`` is a real response from
the spikes of 2026-12-01 and 2026-12-02 (spike report, *Spikes 1 and 2* and
*Spike 8*), with the buyer's name, address, user id, photo URLs and text
answer replaced. The size was recorded on Etsy's standard size property
(62809790533, unisex letter scale); custom listings now use the custom property
513 "Clothing sizes", as the shop's Printify listings do, so the size entries
in ``inventory-read``, ``receipt-paid`` and ``receipt-shipped`` carry 513 with
no scale, the receipt's size reading "S" rather than "S US letter".
``properties-read`` is a Printify-synced shop listing's attributes, read by e2e run
47074747602 on 2026-12-03. Contract tests replay them through the HTTP clients; the
shared-contract cases seed the fakes from the same files, so a fake that drifts
from what Etsy sent fails beside the client that decodes it.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

CASSETTES = Path(__file__).resolve().parents[1] / "fixtures" / "etsy" / "custom-orders"


def cassette(name: str) -> Any:
    return json.loads((CASSETTES / name).read_text(encoding="utf-8"))
