"""A workspace whose fixture listing is a deployed custom listing, as the buyer simulator
finds one: an Etsy listing id, the sizes and colours and questions its deploy applied, and
the question ids Etsy gave them."""

from __future__ import annotations

from pathlib import Path

import yaml

from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, copy_listing, edit_listing, set_etsy_shop_id

SHOP_ID = 50_000_001
ETSY_LISTING_ID = 4_400_000_001
PHOTO_QUESTION_ID = 1_463_201_270_401
NAME_QUESTION_ID = 1_463_201_270_403
QUESTIONS = [
    {"id": "photo", "type": "photo", "label": "Main photo", "required": True, "fills": "subject"},
    {
        "id": "name",
        "type": "text",
        "label": "Name to add (optional)",
        "max_length": 12,
        "fills": "name",
    },
]
OFFERS = [
    {"size": "S", "colour": "Black", "price": 3400},
    {"size": "M", "colour": "Black", "price": 3400},
    {"size": "M", "colour": "White", "price": 3400},
]


def deployed_custom_listing(root: Path) -> Workspace:
    edit_listing(
        root,
        kind="custom",
        custom={
            "brief": "A woodcut of the {subject}, with {name} below.",
            "questions": QUESTIONS,
            "proofs": [{"model": "nano-banana-2.1"}],
            "proof_mockup": {"template": "flat-lay-01"},
        },
    )
    set_etsy_shop_id(root, SHOP_ID)
    workspace = Workspace.discover(root_override=root)
    lock = Lockfile.empty(tool_version="test", applied_at="2026-12-04T09:00:00+00:00")
    lock = lock.model_copy(
        update={
            "remote": {"etsy_listing_id": ETSY_LISTING_ID},
            "applied": {"etsy_inventory": {"currency": "USD", "offers": OFFERS}},
        }
    )
    lock.write(workspace.lock_file(FIXTURE_LISTING))
    recorded = {
        PHOTO_QUESTION_ID: {"question": "photo", "text": "Main photo"},
        NAME_QUESTION_ID: {"question": "name", "text": "Name to add (optional)"},
    }
    workspace.generated_file(FIXTURE_LISTING).write_text(
        yaml.safe_dump({"personalization": recorded}), encoding="utf-8"
    )
    return workspace


STOCK_LISTING = "duck-tee"
STOCK_ETSY_LISTING_ID = 4_400_000_002


def deployed_stock_listing(root: Path) -> Workspace:
    """A second listing, a stock design deployed to Etsy, beside whatever the fixture is."""
    copy_listing(root, STOCK_LISTING)
    workspace = Workspace.discover(root_override=root)
    lock = Lockfile.empty(tool_version="test", applied_at="2026-12-04T09:00:00+00:00")
    lock = lock.model_copy(
        update={
            "remote": {"etsy_listing_id": STOCK_ETSY_LISTING_ID},
            "applied": {"etsy_inventory": {"currency": "USD", "offers": OFFERS}},
        }
    )
    lock.write(workspace.lock_file(STOCK_LISTING))
    return workspace
