"""What the seller changes on one listing while reviewing its batch."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass

import yaml

from etsy_listings.core.application.batch_workflow import read_batch, reviewable_row
from etsy_listings.core.application.listing_reads import image_versions
from etsy_listings.core.application.refusals import InvalidDocumentEditError, SharedImageFlagError
from etsy_listings.core.batches import Batch, BatchRow, BatchStore
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.errors import MissingError
from etsy_listings.core.workspace.facts import WorkspaceFacts
from etsy_listings.core.workspace.workspace import Workspace


@dataclass(frozen=True)
class ReviewedRow:
    workspace: Workspace
    batches: BatchStore
    batch: str
    row: str

    @contextmanager
    def _held(self) -> Iterator[tuple[Batch, BatchRow]]:
        # Lock order: the batch's, then the listing document's, as BatchStore.following_rename.
        # The batch's also keeps the listing from being renamed before it is written.
        with self.batches.lock(self.batch):
            batch = read_batch(self.workspace, self.batches, self.batch)
            try:
                yield batch, reviewable_row(batch, self.row)
            except (ConfigLoadError, yaml.YAMLError) as exc:
                raise InvalidDocumentEditError({"__root__": str(exc)}) from exc

    def flag(self, image: str) -> None:
        with self._held() as (batch, row):
            listing = self.workspace.load_listing(row.name)
            facts = WorkspaceFacts.gather(self.workspace)
            versions = image_versions(self.workspace, facts, listing, row.name, {image})
            if image not in versions:
                raise MissingError("That image isn't in the gallery any more")
            if image in batch.template["media"]:
                raise SharedImageFlagError
            self.batches.flag(batch.id, row.id, image, versions[image])

    def unflag(self, image: str) -> None:
        """An image that has no flag, or is gone, changes nothing."""
        with self._held() as (batch, row):
            self.batches.unflag(batch.id, row.id, image)
