"""Buyer messages drafted from a custom listing's text for each kind, over the shop's
defaults (customizable designs design.md, *Buyer messages*; technical design, *Buyer
message templates*).

A listing's ``custom.messages.<kind>`` names a ``common-copy/`` file with the
``buyer-message`` target or holds its own text; a kind it doesn't name uses the file
``settings.yaml``'s ``custom_designs.messages`` names. The app fills the placeholders and
nothing rewrites the text: the seller can still edit it in Etsy's reply box before sending.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from importlib import resources
from pathlib import Path
from typing import Final, Literal

from etsy_listings.core.config.custom_designs import (
    BUYER_MESSAGE_KINDS,
    DEFAULT_MESSAGE_REFS,
    BuyerMessageKind,
    CustomDesignsSettings,
)
from etsy_listings.core.config.custom_listing import CustomListing
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.workspace.common_copy import (
    BUYER_MESSAGE_TARGET,
    FRONT_MATTER_DELIMITER,
    CommonCopyDocument,
    CommonCopyError,
    parse_common_copy,
    require_target,
)
from etsy_listings.core.workspace.revisions import read_revisioned, replace_if_unchanged
from etsy_listings.core.workspace.workspace import Workspace

ORDER_PLACEHOLDERS: Final[dict[str, str]] = {
    "buyer_first_name": "Buyer's first name",
    "subject_name": "Pet's name",
    "product": "Product",
    "colour": "Colour",
    "size": "Size",
    "revisions_left": "Revisions left",
    "reply_within": "Reply time",
    "extra_revision_price": "Extra revision price",
    "photo_problem": "Photo problem",
    "shop_name": "Shop name",
}
"""design.md, *Buyer messages › Placeholders*: every order's, with the label the editor shows."""

PLACEHOLDERS: Final = frozenset(ORDER_PLACEHOLDERS)

MESSAGE_TITLES: Final[dict[BuyerMessageKind, str]] = {
    "photo-request": "Photo request",
    "proof": "Proof",
    "revised-proof": "Revised proof",
    "extra-revised-proof": "Revised proof, first extra",
    "extra-revision-price": "Extra revision price",
    "reminder": "Reminder",
    "printing-notice": "Printing notice",
}
"""In the order a buyer meets them."""

_PLACEHOLDER: Final = re.compile(r"\{([a-z_][a-z0-9_]*)\}")

Value = str | int | None


class BuyerMessageError(RefusedError): ...


def question_placeholders(custom: CustomListing | None) -> dict[str, str]:
    """What this listing's text and choice questions fill, labelled by the question. A photo
    question's answer is a file, never text for a buyer."""
    questions = custom.questions if custom else []
    return {
        question.fills: question.label.strip() or question.fills
        for question in questions
        if question.type != "photo" and question.fills not in ORDER_PLACEHOLDERS
    }


def placeholders_for(custom: CustomListing | None) -> frozenset[str]:
    return PLACEHOLDERS | frozenset(question_placeholders(custom))


@dataclass(frozen=True)
class Segment:
    text: str
    placeholder: str | None = None
    """The placeholder this text filled, or ``None`` for the template's own words."""


@dataclass(frozen=True)
class Filled:
    lines: tuple[tuple[Segment, ...], ...]
    dropped: int
    """Lines left out because a placeholder on them had no value."""

    @property
    def text(self) -> str:
        return "\n".join("".join(s.text for s in line) for line in self.lines).strip()


def fill_segments(
    template: str, values: Mapping[str, Value], *, known: frozenset[str] = PLACEHOLDERS
) -> Filled:
    """``template`` filled from ``values``, as segments that say which text a placeholder
    filled.

    A line with a placeholder that is empty, ``None`` or not given is dropped, so a message
    never reads "Hi , here is the proof"; the blank lines around a dropped paragraph collapse
    to one. A placeholder outside ``known`` is refused rather than sent to a buyer.
    """
    refuse_unknown_placeholders(template, known)
    texts = {name: _text(values.get(name)) for name in known}
    kept: list[tuple[Segment, ...]] = []
    dropped = 0
    for line in template.splitlines():
        if not all(texts[name] for name in _PLACEHOLDER.findall(line)):
            dropped += 1
            continue
        kept.append(_segments(line, texts))
    return Filled(_tidy(kept), dropped)


def fill_buyer_message(
    template: str, values: Mapping[str, Value], *, known: frozenset[str] = PLACEHOLDERS
) -> str:
    """:func:`fill_segments`'s text."""
    return fill_segments(template, values, known=known).text


def _segments(line: str, texts: Mapping[str, str]) -> tuple[Segment, ...]:
    segments: list[Segment] = []
    at = 0
    for match in _PLACEHOLDER.finditer(line):
        if match.start() > at:
            segments.append(Segment(line[at : match.start()]))
        segments.append(Segment(texts[match.group(1)], match.group(1)))
        at = match.end()
    if at < len(line) or not segments:
        segments.append(Segment(line[at:]))
    return tuple(segments)


def refuse_unknown_placeholders(template: str, known: frozenset[str] = PLACEHOLDERS) -> None:
    unknown = sorted(set(_PLACEHOLDER.findall(template)) - known)
    if unknown:
        names = ", ".join(f"{{{name}}}" for name in unknown)
        names_known = ", ".join(f"{{{name}}}" for name in sorted(known))
        raise BuyerMessageError(f"unknown placeholder {names}; use one of {names_known}")


def _text(value: Value) -> str:
    return "" if value is None else str(value).strip()


def _blank(line: tuple[Segment, ...]) -> bool:
    return not "".join(s.text for s in line).strip()


def _tidy(lines: list[tuple[Segment, ...]]) -> tuple[tuple[Segment, ...], ...]:
    tidied: list[tuple[Segment, ...]] = []
    for line in lines:
        if _blank(line) and (not tidied or _blank(tidied[-1])):
            continue
        tidied.append(line)
    while tidied and _blank(tidied[-1]):
        tidied.pop()
    return tuple(tidied)


def reply_within_text(hours: int) -> str:
    """``{reply_within}``: hours, not a clock time, because Etsy doesn't give
    the buyer's time zone (design.md, *Reply time*)."""
    return f"{hours} hour" if hours == 1 else f"{hours} hours"


SourceKind = Literal["default", "file", "listing"]


@dataclass(frozen=True)
class MessageText:
    """One kind's text for a listing and where it came from: the shop's default file, a file
    the listing names, or the listing's own text (``ref`` is then ``None``)."""

    kind: BuyerMessageKind
    source: SourceKind
    ref: str | None
    body: str


def message_text(
    workspace: Workspace,
    kind: BuyerMessageKind,
    *,
    settings: CustomDesignsSettings,
    custom: CustomListing | None,
) -> MessageText:
    named = custom.messages.get(kind) if custom else None
    if named is not None and named.text is not None:
        return MessageText(kind, "listing", None, named.text)
    if named is not None and named.ref is not None:
        return MessageText(kind, "file", named.ref, _template(workspace, named.ref).body)
    ref = settings.messages[kind]
    return MessageText(kind, "default", ref, _template(workspace, ref).body)


def draft_buyer_message(
    workspace: Workspace,
    kind: BuyerMessageKind,
    values: Mapping[str, Value],
    *,
    settings: CustomDesignsSettings,
    custom: CustomListing | None = None,
) -> str:
    """The ``kind`` message filled from ``values``, from the text the listing's ``custom``
    block chooses for it, else the shop's default."""
    text = message_text(workspace, kind, settings=settings, custom=custom)
    return fill_buyer_message(text.body, values, known=placeholders_for(custom))


def seeded_kind(ref: str) -> BuyerMessageKind | None:
    """The kind whose packaged default ``ref`` is, if it is one."""
    for kind, default in DEFAULT_MESSAGE_REFS.items():
        if default == ref:
            return kind
    return None


def _template(workspace: Workspace, ref: str) -> CommonCopyDocument:
    try:
        return workspace.load_common_copy(ref, target=BUYER_MESSAGE_TARGET)
    except CommonCopyError as exc:
        # A workspace set up before custom designs has no templates yet; the
        # shop's default stands in until `setup` seeds it.
        kind = seeded_kind(ref)
        if kind is None or workspace.common_copy_file(ref).exists():
            raise BuyerMessageError(str(exc)) from exc
        return parse_common_copy(ref, default_template_text(kind))


def default_template_text(kind: BuyerMessageKind) -> str:
    """The shop's default ``kind`` template, front matter included."""
    return (
        resources.files("etsy_listings.core.application.resources")
        .joinpath(Path(DEFAULT_MESSAGE_REFS[kind]).name)
        .read_text(encoding="utf-8")
    )


@dataclass(frozen=True)
class BuyerMessageTemplate:
    """One kind's shop default as the Admin page edits it: the file ``settings`` names for it,
    and the revision its next save must name."""

    kind: BuyerMessageKind
    ref: str
    revision: str
    document: CommonCopyDocument | None
    problem: str | None = None
    """Why the file can't be edited here (missing, or not a buyer message)."""


def buyer_message_templates(
    workspace: Workspace, settings: CustomDesignsSettings
) -> list[BuyerMessageTemplate]:
    return [
        _read_template(workspace, kind, settings.messages[kind]) for kind in BUYER_MESSAGE_KINDS
    ]


def save_buyer_message(
    workspace: Workspace,
    kind: BuyerMessageKind,
    *,
    body: str,
    expected_revision: str,
    settings: CustomDesignsSettings,
) -> BuyerMessageTemplate:
    """The template's text replaced and its front matter kept, refused on an unknown
    placeholder or a revision another save replaced (:class:`RevisionConflictError`). A default
    template the workspace lacks is written whole."""
    refuse_unknown_placeholders(body)
    ref = settings.messages[kind]

    def change(source: bytes) -> bytes:
        text = source.decode("utf-8-sig") if source else _absent_text(ref)
        _checked(ref, text)
        return with_body(text, body).encode()

    replace_if_unchanged(workspace.common_copy_file(ref), expected_revision, change, absent_ok=True)
    return _read_template(workspace, kind, ref)


def with_body(text: str, body: str) -> str:
    """``text``'s front matter over ``body``."""
    lines = text.splitlines()
    end = lines.index(FRONT_MATTER_DELIMITER, 1)
    front = "\n".join(lines[: end + 1])
    message = body.strip("\n")
    return f"{front}\n{message}\n"


def _read_template(workspace: Workspace, kind: BuyerMessageKind, ref: str) -> BuyerMessageTemplate:
    source, revision = read_revisioned(workspace.common_copy_file(ref), absent_ok=True)
    try:
        text = source.decode("utf-8-sig") if source else _absent_text(ref)
        return BuyerMessageTemplate(kind, ref, revision, _checked(ref, text))
    except (BuyerMessageError, CommonCopyError) as exc:
        return BuyerMessageTemplate(kind, ref, revision, None, problem=str(exc))


def _absent_text(ref: str) -> str:
    kind = seeded_kind(ref)
    if kind is None:
        raise BuyerMessageError(f"{ref!r}: file not found")
    return default_template_text(kind)


def _checked(ref: str, text: str) -> CommonCopyDocument:
    document = parse_common_copy(ref, text)
    require_target(ref, document, BUYER_MESSAGE_TARGET)
    return document


def seed_buyer_messages(root: Path) -> tuple[str, ...]:
    """Write each default template the workspace at ``root`` lacks, and name
    the ones written. A template already there is the seller's and is never
    touched."""
    seeded: list[str] = []
    for kind in BUYER_MESSAGE_KINDS:
        ref = DEFAULT_MESSAGE_REFS[kind]
        path = root / ref
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            with path.open("xb") as file:
                file.write(default_template_text(kind).encode("utf-8"))
        except FileExistsError:
            continue
        seeded.append(ref)
    return tuple(seeded)
