from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from etsy_listings.core.batches.records import (
    UNDRAFTED,
    BatchRow,
    batch_status,
    has_listing,
)
from etsy_listings.core.batches.records import (
    BatchStatus as BatchStatus,
)


@dataclass(frozen=True)
class Standing:
    status: BatchStatus
    listings: int
    drafted: int
    reviewed: int
    undrafted: int
    failures: int
    """Rows needing Retry: creation or AI failed, the listing not deleted."""


def standing(rows: Sequence[BatchRow]) -> Standing:
    live = [row for row in rows if has_listing(row)]
    return Standing(
        status=batch_status(rows),
        listings=len(live),
        drafted=sum(row.ai == "done" for row in live),
        reviewed=sum(row.reviewed for row in live),
        undrafted=sum(row.ai in UNDRAFTED for row in live),
        failures=sum(
            row.creation == "failed" or (has_listing(row) and row.ai == "failed") for row in rows
        ),
    )
