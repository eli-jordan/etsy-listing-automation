"""A custom listing's Buyer messages tab: the common-copy files its messages may take their text
from, how many other listings use each, its placeholders, a preview filled from its samples,
and the file edits the tab makes (customizable designs design.md, *Buyer messages*).

Which source each message uses is the listing's ``custom.messages``, saved through the
listing document like the rest of the ``custom:`` block.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable, Mapping
from dataclasses import dataclass

import yaml

from etsy_listings.core.application.buyer_messages import (
    MESSAGE_TITLES,
    ORDER_PLACEHOLDERS,
    BuyerMessageError,
    Filled,
    default_template_text,
    fill_segments,
    placeholders_for,
    question_placeholders,
    refuse_unknown_placeholders,
    seeded_kind,
    with_body,
)
from etsy_listings.core.application.orders.messages import sample_values
from etsy_listings.core.config.custom_designs import (
    BUYER_MESSAGE_KINDS,
    DEFAULT_MESSAGE_REFS,
    BuyerMessageKind,
    CustomDesignsSettings,
)
from etsy_listings.core.config.custom_listing import CustomListing
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.errors import MissingError, StaleError
from etsy_listings.core.orders.samples import list_samples
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.common_copy import (
    BUYER_MESSAGE_TARGET,
    FRONT_MATTER_DELIMITER,
    CommonCopyDocument,
    CommonCopyError,
    parse_common_copy,
)
from etsy_listings.core.workspace.revisions import (
    ABSENT_REVISION,
    RevisionConflictError,
    read_revisioned,
    replace_if_unchanged,
)
from etsy_listings.core.workspace.workspace import PathEscapesWorkspaceError, Workspace


class MessageFileStaleError(StaleError):
    def __init__(self, ref: str) -> None:
        super().__init__(f"{ref} changed on disk, nothing overwritten; reload it first")


class MessageFileMissingError(MissingError):
    def __init__(self, ref: str) -> None:
        super().__init__(f"{ref}: file not found")


@dataclass(frozen=True)
class MessageFile:
    """One ``common-copy/`` file as the tab shows it."""

    ref: str
    revision: str
    """What the file's next save must name; ``absent`` while a seeded default isn't written."""
    document: CommonCopyDocument
    default_body: str | None
    """The packaged text of a seeded default file, for *Reset to default*; else ``None``."""
    used_by_others: int = 0
    """Other custom listings whose messages use this file, explicitly or as the shop default."""


def message_files(
    workspace: Workspace, settings: CustomDesignsSettings, *, listing: str
) -> list[MessageFile]:
    """Every common-copy file that parses, buyer messages and description snippets alike, and
    each seeded default the workspace lacks, with how many listings other than ``listing``
    use it."""
    usage = file_usage(workspace, settings, excluding=listing)
    files = {ref: file for ref in _refs(workspace) if (file := _read_file(workspace, ref))}
    return [
        MessageFile(f.ref, f.revision, f.document, f.default_body, usage[f.ref])
        for f in sorted(files.values(), key=lambda f: f.ref)
    ]


def _refs(workspace: Workspace) -> list[str]:
    written = [f"{layout.COMMON_COPY_DIR}/{path.name}" for path in workspace.common_copy_files()]
    return sorted(set(written) | set(DEFAULT_MESSAGE_REFS.values()))


def _read_file(workspace: Workspace, ref: str) -> MessageFile | None:
    source, revision = read_revisioned(workspace.common_copy_file(ref), absent_ok=True)
    try:
        document = parse_common_copy(ref, _current_text(ref, source))
    except (MessageFileMissingError, CommonCopyError, UnicodeDecodeError):
        return None
    kind = seeded_kind(ref)
    default = parse_common_copy(ref, default_template_text(kind)).body if kind else None
    return MessageFile(ref, revision, document, default)


def file_usage(
    workspace: Workspace, settings: CustomDesignsSettings, *, excluding: str | None = None
) -> Counter[str]:
    """For each ref, how many custom listings' messages use it."""
    usage: Counter[str] = Counter()
    for name in workspace.listing_names():
        if name == excluding:
            continue
        custom = _custom_block(workspace, name)
        if custom is not None:
            usage.update(used_refs(custom, settings))
    return usage


def used_refs(custom: CustomListing, settings: CustomDesignsSettings) -> set[str]:
    refs: set[str] = set()
    for kind in BUYER_MESSAGE_KINDS:
        named = custom.messages.get(kind)
        if named is None:
            refs.add(settings.messages[kind])
        elif named.ref is not None:
            refs.add(named.ref)
    return refs


def _custom_block(workspace: Workspace, name: str) -> CustomListing | None:
    try:
        listing = workspace.load_listing(name)
    except (OSError, ValueError):
        return None
    if listing.kind != "custom":
        return None
    return listing.custom or CustomListing()


@dataclass(frozen=True)
class Placeholders:
    order: dict[str, str]
    questions: dict[str, str]


def listing_placeholders(custom: CustomListing | None) -> Placeholders:
    return Placeholders(dict(ORDER_PLACEHOLDERS), question_placeholders(custom))


@dataclass(frozen=True)
class SampleOrder:
    id: str
    label: str


def sample_orders(workspace: Workspace, listing: str) -> list[SampleOrder]:
    return [SampleOrder(s.id, s.label) for s in list_samples(workspace, listing)]


@dataclass(frozen=True)
class PreviewRequest:
    kind: BuyerMessageKind
    text: str
    sample: str | None
    """A sample's id; any other id previews with each placeholder's name."""


def preview(
    workspace: Workspace,
    listing_name: str,
    request: PreviewRequest,
    *,
    settings: CustomDesignsSettings,
) -> Filled:
    """The text filled as the sample order would read it, or with each placeholder's name when
    the listing has no such sample. Refused on a placeholder this listing doesn't have."""
    listing = workspace.load_listing(listing_name)
    known = placeholders_for(listing.custom)
    for sample in list_samples(workspace, listing_name):
        if sample.id == request.sample:
            values = sample_values(workspace, listing, sample, kind=request.kind, settings=settings)
            return fill_segments(request.text, values, known=known)
    return fill_segments(request.text, _named(listing), known=known)


def _named(listing: Listing) -> dict[str, str | int | None]:
    labels = listing_placeholders(listing.custom)
    return {key: f"[{label}]" for key, label in (labels.order | labels.questions).items()}


def save_message_file(
    workspace: Workspace, ref: str, *, body: str, expected_revision: str, known: frozenset[str]
) -> MessageFile:
    """The file's text replaced and its front matter kept. A seeded default the workspace lacks
    is written whole. Refused on a placeholder outside ``known``, a file that is no buyer
    message, or a revision another save replaced."""
    refuse_unknown_placeholders(body, known)

    def change(source: bytes) -> bytes:
        text = _current_text(ref, source)
        document = parse_common_copy(ref, text)
        if BUYER_MESSAGE_TARGET not in document.targets:
            raise BuyerMessageError(f"{ref} is not a buyer message; use it as one first")
        return with_body(text, body).encode()

    return _replace(workspace, ref, expected_revision, change)


def add_message_target(workspace: Workspace, ref: str, *, expected_revision: str) -> MessageFile:
    """``buyer-message`` added to the file's targets, so a description snippet can be a buyer
    message too."""

    def change(source: bytes) -> bytes:
        text = _current_text(ref, source)
        parse_common_copy(ref, text)
        lines = text.splitlines()
        end = lines.index(FRONT_MATTER_DELIMITER, 1)
        header = yaml.safe_load("\n".join(lines[1:end])) or {}
        targets = [str(t) for t in header.get("targets") or []]
        if BUYER_MESSAGE_TARGET in targets:
            return source
        header["targets"] = [*targets, BUYER_MESSAGE_TARGET]
        body = "\n".join(lines[end + 1 :])
        return f"{_front_matter(header)}{body}\n".encode()

    return _replace(workspace, ref, expected_revision, change)


def reset_message_file(workspace: Workspace, ref: str, *, expected_revision: str) -> MessageFile:
    """A seeded default file back to the shop's packaged text, front matter included."""
    kind = seeded_kind(ref)
    if kind is None:
        raise BuyerMessageError(f"{ref} is not one of the shop's seeded messages")
    return _replace(workspace, ref, expected_revision, _always(default_template_text(kind)))


def _always(text: str) -> Callable[[bytes], bytes]:
    data = text.encode()
    return lambda _source: data


def create_message_file(
    workspace: Workspace, kind: BuyerMessageKind, *, body: str, known: frozenset[str]
) -> MessageFile:
    """``common-copy/buyer-message-<kind>-<n>.md`` holding ``body``, at the first free ``n``
    from 2, titled after the message."""
    refuse_unknown_placeholders(body, known)
    n = 2
    while True:
        ref = f"{layout.COMMON_COPY_DIR}/buyer-message-{kind}-{n}.md"
        n += 1
        if workspace.common_copy_file(ref).exists():
            continue
        header = {
            "title": f"{MESSAGE_TITLES[kind]} {n - 1}",
            "targets": [BUYER_MESSAGE_TARGET],
            "message": kind,
        }
        try:
            return _replace(
                workspace, ref, ABSENT_REVISION, _always(with_body(_front_matter(header), body))
            )
        except MessageFileStaleError:
            continue


def _front_matter(header: Mapping[str, object]) -> str:
    front = yaml.safe_dump(header, sort_keys=False, allow_unicode=True).rstrip("\n")
    return f"{FRONT_MATTER_DELIMITER}\n{front}\n{FRONT_MATTER_DELIMITER}\n"


def _current_text(ref: str, source: bytes) -> str:
    if source:
        return source.decode("utf-8-sig")
    kind = seeded_kind(ref)
    if kind is None:
        raise MessageFileMissingError(ref)
    return default_template_text(kind)


def _replace(
    workspace: Workspace, ref: str, expected_revision: str, change: Callable[[bytes], bytes]
) -> MessageFile:
    try:
        path = workspace.common_copy_file(ref)
    except PathEscapesWorkspaceError as exc:
        raise BuyerMessageError(f"{ref!r} is not a file under common-copy/") from exc
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        replace_if_unchanged(path, expected_revision, change, absent_ok=True)
    except RevisionConflictError as exc:
        raise MessageFileStaleError(ref) from exc
    except CommonCopyError as exc:
        raise BuyerMessageError(str(exc)) from exc
    saved = _read_file(workspace, ref)
    if saved is None:
        raise BuyerMessageError(f"{ref} no longer reads as common copy")
    return saved
