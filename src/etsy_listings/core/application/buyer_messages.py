"""Buyer messages drafted from the shop's templates (customizable designs
design.md, *Buyer messages*; technical design, *Buyer message templates*).

The templates are ``common-copy/`` files with the ``buyer-message`` target,
one per kind, chosen by ``settings.yaml``'s ``custom_designs.messages``. The
app fills their placeholders and nothing rewrites the text: the seller can
still edit it in Etsy's reply box before sending.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from importlib import resources
from pathlib import Path
from typing import Final

from etsy_listings.core.config.custom_designs import (
    BUYER_MESSAGE_KINDS,
    DEFAULT_MESSAGE_REFS,
    BuyerMessageKind,
    CustomDesignsSettings,
)
from etsy_listings.core.errors import UserFacingError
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

PLACEHOLDERS: Final = frozenset(
    {
        "buyer_first_name",
        "subject_name",
        "product",
        "colour",
        "size",
        "revisions_left",
        "reply_within",
        "shop_name",
        "photo_problem",
        "extra_revision_price",
    }
)
"""design.md, *Buyer messages › Placeholders*."""

_PLACEHOLDER: Final = re.compile(r"\{([a-z_]+)\}")

Value = str | int | None


class BuyerMessageError(UserFacingError, ValueError): ...


def fill_buyer_message(template: str, values: Mapping[str, Value]) -> str:
    """``template`` with its placeholders filled from ``values``.

    A line with a placeholder that is empty, ``None`` or not given is
    dropped, so a message never reads "Hi , here is the proof"; the blank
    lines around a dropped paragraph collapse to one. A placeholder that is
    not one of :data:`PLACEHOLDERS` is refused rather than sent to a buyer.
    """
    _refuse_unknown_placeholders(template)
    texts = {name: _text(values.get(name)) for name in PLACEHOLDERS}
    kept = [
        _PLACEHOLDER.sub(lambda match: texts[match.group(1)], line)
        for line in template.splitlines()
        if all(texts[name] for name in _PLACEHOLDER.findall(line))
    ]
    return _tidy(kept)


def _refuse_unknown_placeholders(template: str) -> None:
    unknown = sorted(set(_PLACEHOLDER.findall(template)) - PLACEHOLDERS)
    if unknown:
        names = ", ".join(f"{{{name}}}" for name in unknown)
        known = ", ".join(f"{{{name}}}" for name in sorted(PLACEHOLDERS))
        raise BuyerMessageError(f"unknown placeholder {names}; use one of {known}")


def _text(value: Value) -> str:
    return "" if value is None else str(value).strip()


def _tidy(lines: list[str]) -> str:
    tidied: list[str] = []
    for line in lines:
        if not line.strip() and (not tidied or not tidied[-1].strip()):
            continue
        tidied.append(line)
    return "\n".join(tidied).strip()


def reply_within_text(hours: int) -> str:
    """``{reply_within}``: hours, not a clock time, because Etsy doesn't give
    the buyer's time zone (design.md, *Reply time*)."""
    return f"{hours} hour" if hours == 1 else f"{hours} hours"


def draft_buyer_message(
    workspace: Workspace,
    kind: BuyerMessageKind,
    values: Mapping[str, Value],
    *,
    settings: CustomDesignsSettings,
) -> str:
    """The ``kind`` message filled from ``values``, from the template
    ``settings`` names for it."""
    ref = settings.messages[kind]
    document = _template(workspace, kind, ref)
    if document.message != kind:
        raise BuyerMessageError(
            f"{ref!r} is the {document.message} message, not the {kind} one; point "
            f"custom_designs.messages.{kind} at a {kind} template"
        )
    return fill_buyer_message(document.body, values)


def _template(workspace: Workspace, kind: BuyerMessageKind, ref: str) -> CommonCopyDocument:
    try:
        return workspace.load_common_copy(ref, target=BUYER_MESSAGE_TARGET)
    except CommonCopyError as exc:
        # A workspace set up before custom designs has no templates yet; the
        # shop's default stands in until `setup` seeds it.
        if ref != DEFAULT_MESSAGE_REFS[kind] or workspace.common_copy_file(ref).exists():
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
    """One kind's template as the Admin page edits it: the file ``settings`` names for it, and
    the revision its next save must name."""

    kind: BuyerMessageKind
    ref: str
    revision: str
    document: CommonCopyDocument | None
    problem: str | None = None
    """Why the file can't be edited here (missing, or not a template of this kind)."""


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
    _refuse_unknown_placeholders(body)
    ref = settings.messages[kind]

    def change(source: bytes) -> bytes:
        text = source.decode("utf-8-sig") if source else _absent_text(kind, ref)
        _checked(kind, ref, text)
        lines = text.splitlines()
        end = lines.index(FRONT_MATTER_DELIMITER, 1)
        front = "\n".join(lines[: end + 1])
        message = body.strip("\n")
        return f"{front}\n{message}\n".encode()

    replace_if_unchanged(workspace.common_copy_file(ref), expected_revision, change, absent_ok=True)
    return _read_template(workspace, kind, ref)


def _read_template(workspace: Workspace, kind: BuyerMessageKind, ref: str) -> BuyerMessageTemplate:
    source, revision = read_revisioned(workspace.common_copy_file(ref), absent_ok=True)
    try:
        text = source.decode("utf-8-sig") if source else _absent_text(kind, ref)
        return BuyerMessageTemplate(kind, ref, revision, _checked(kind, ref, text))
    except (BuyerMessageError, CommonCopyError) as exc:
        return BuyerMessageTemplate(kind, ref, revision, None, problem=str(exc))


def _absent_text(kind: BuyerMessageKind, ref: str) -> str:
    if ref != DEFAULT_MESSAGE_REFS[kind]:
        raise BuyerMessageError(f"{ref!r}: file not found")
    return default_template_text(kind)


def _checked(kind: BuyerMessageKind, ref: str, text: str) -> CommonCopyDocument:
    document = parse_common_copy(ref, text)
    require_target(ref, document, BUYER_MESSAGE_TARGET)
    if document.message != kind:
        raise BuyerMessageError(f"{ref!r} is the {document.message} message, not the {kind} one")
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
