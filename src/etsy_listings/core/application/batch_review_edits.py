"""What the seller changes on one listing while reviewing its batch."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Literal

import yaml
from pydantic import ValidationError

from etsy_listings.core.application.batch_workflow import read_batch, reviewable_row
from etsy_listings.core.application.listing_edits import change_listing
from etsy_listings.core.application.listing_reads import image_versions
from etsy_listings.core.application.refusals import (
    BatchSetupNotOfferedError,
    InvalidDocumentEditError,
    SharedImageFlagError,
    field_errors_of,
)
from etsy_listings.core.batches import Batch, BatchRow, BatchStore, SetupAnswer, SetupPart
from etsy_listings.core.batches.reviewing import (
    as_mapping,
    offers_batch,
    setup_fields,
    setup_values,
    with_setup_fields,
)
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.errors import MissingError
from etsy_listings.core.workspace.facts import WorkspaceFacts
from etsy_listings.core.workspace.listing_documents import Document, ListingDocuments
from etsy_listings.core.workspace.workspace import Workspace

SetupChoice = Literal["batch", "listing", "ask"]


@dataclass(frozen=True)
class Words:
    """``None`` leaves what the listing has."""

    title: str | None = None
    lead: str | None = None
    tags: list[str] | None = None

    def put_on(self, document: Document) -> Document:
        etsy = as_mapping(document.get("etsy"))
        written: dict[str, object] = {"title": self.title, "tags": self.tags}
        if self.lead is not None:
            written["description"] = {**as_mapping(etsy.get("description")), "lead": self.lead}
        given = {name: value for name, value in written.items() if value is not None}
        return {**document, "etsy": {**etsy, **given}}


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
            except ValidationError as exc:
                raise InvalidDocumentEditError(field_errors_of(exc)) from exc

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

    def answer_setup(self, part: SetupPart, choice: SetupChoice) -> None:
        with self._held() as (batch, row):
            match choice:
                case "batch":
                    self._use_batchs(batch, row, part)
                case "listing":
                    self._keep(batch, row, part)
                case "ask":
                    self._ask_again(batch, row, part)

    def _keep(self, batch: Batch, row: BatchRow, part: SetupPart) -> None:
        document = ListingDocuments(self.workspace).read(row.name)
        # Nothing of its own to keep, and an answer here would lose what Undo puts back.
        if not _is_batchs(batch, document, part):
            kept = SetupAnswer(choice="listing", had=setup_fields(document, part))
            self.batches.answer(batch.id, row.id, part, kept)

    def _use_batchs(self, batch: Batch, row: BatchRow, part: SetupPart) -> None:
        answers: list[SetupAnswer] = []

        def use(document: Document) -> Document:
            if not offers_batch(part, same_garment=_is_batchs(batch, document, "garment")):
                raise BatchSetupNotOfferedError(part)
            if _is_batchs(batch, document, part):
                return document
            answers.append(SetupAnswer(choice="batch", had=setup_fields(document, part)))
            return with_setup_fields(document, part, setup_fields(batch.template, part))

        self._change(row, use)
        for answer in answers:
            self.batches.answer(batch.id, row.id, part, answer)

    def _ask_again(self, batch: Batch, row: BatchRow, part: SetupPart) -> None:
        answer = row.setup.get(part)

        def put_back(document: Document) -> Document:
            if answer is None or not _is_batchs(batch, document, part):
                return document
            return with_setup_fields(document, part, answer.had)

        if answer is not None and answer.choice == "batch":
            self._change(row, put_back)
        self.batches.answer(batch.id, row.id, part, None)

    def write_words(self, words: Words) -> None:
        with self._held() as (_, row):
            self._change(row, words.put_on)

    def _change(self, row: BatchRow, change: Callable[[Document], Document]) -> None:
        # Never the gallery or the lifecycle: change_listing locks every batch of a listing whose
        # images or deletion changed, and one batch is locked already.
        refused = change_listing(self.workspace, row.name, change, batches=self.batches)
        if refused is not None:
            raise InvalidDocumentEditError(refused.field_errors)


def _is_batchs(batch: Batch, document: Document, part: SetupPart) -> bool:
    batchs, own = (setup_fields(source, part) for source in (batch.template, document))
    return setup_values(own, part) == setup_values(batchs, part)
