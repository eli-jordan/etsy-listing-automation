from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Final, Literal, get_args

import yaml

from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.config.custom_designs import BUYER_MESSAGE_KINDS, BuyerMessageKind
from etsy_listings.core.config.errors import safe_load_yaml

_MAX_CACHED_CHARS = 64 * 1024
_PARSED_CACHE: BoundedCache[tuple[str, str], CommonCopyDocument] = BoundedCache(256)

FRONT_MATTER_DELIMITER = "---"
CommonCopyTarget = Literal["description", "buyer-message", "follow-up-message"]
"""What a file can be used as: a listing's description body, a custom order's buyer
message template (customizable designs technical design, *Buyer message
templates*), or an order follow-up's template. A file is usable only as the targets it names.
A buyer message file also names the message kinds it serves, such as ``proof``, among its
targets; a follow-up's names its follow-up, such as ``shipped``."""
DESCRIPTION_TARGET: Final = "description"
BUYER_MESSAGE_TARGET: Final = "buyer-message"
FOLLOW_UP_MESSAGE_TARGET: Final = "follow-up-message"
TARGETS: Final[tuple[CommonCopyTarget, ...]] = get_args(CommonCopyTarget)


class CommonCopyError(ValueError): ...


@dataclass(frozen=True)
class CommonCopyDocument:
    title: str
    targets: tuple[str, ...]
    summary: str | None
    body: str
    kinds: tuple[BuyerMessageKind, ...] = ()
    """The buyer messages a ``buyer-message`` file serves, from its targets."""


def _front_matter(ref: str, lines: list[str]) -> tuple[dict[str, Any], int]:
    if not lines or lines[0].strip() != FRONT_MATTER_DELIMITER:
        raise CommonCopyError(
            f"{ref!r}: missing front matter -- expected the file to open with a '---' block"
        )
    try:
        end = lines.index(FRONT_MATTER_DELIMITER, 1)
    except ValueError as exc:
        raise CommonCopyError(f"{ref!r}: front matter is never closed with '---'") from exc

    try:
        header = safe_load_yaml("\n".join(lines[1:end])) or {}
    except yaml.YAMLError as exc:
        raise CommonCopyError(f"{ref!r}: front matter is not valid YAML: {exc}") from exc
    if not isinstance(header, dict):
        raise CommonCopyError(f"{ref!r}: front matter must be a mapping of title/targets/summary")
    return header, end


def _targets(ref: str, raw_targets: object) -> tuple[str, ...]:
    if not isinstance(raw_targets, list) or not raw_targets:
        raise CommonCopyError(f"{ref!r}: front matter is missing targets")
    targets = tuple(str(target) for target in raw_targets)
    if not any(target in TARGETS for target in targets):
        raise CommonCopyError(
            f"{ref!r}: does not target {', '.join(repr(t) for t in TARGETS)} "
            f"(targets: {', '.join(targets) or 'none'})"
        )
    return targets


def _kinds(ref: str, targets: tuple[str, ...]) -> tuple[BuyerMessageKind, ...]:
    kinds = tuple(kind for kind in BUYER_MESSAGE_KINDS if kind in targets)
    is_message = BUYER_MESSAGE_TARGET in targets
    if kinds and not is_message:
        raise CommonCopyError(
            f"{ref!r}: targets a buyer message kind but not {BUYER_MESSAGE_TARGET!r}"
        )
    if is_message and not kinds:
        raise CommonCopyError(
            f"{ref!r}: a buyer message names the messages it serves among its targets, "
            f"one or more of {', '.join(BUYER_MESSAGE_KINDS)}"
        )
    return kinds


def require_target(ref: str, document: CommonCopyDocument, target: CommonCopyTarget) -> None:
    if target not in document.targets:
        raise CommonCopyError(
            f"{ref!r}: does not target {target!r} (targets: {', '.join(document.targets)})"
        )


def parse_common_copy(ref: str, raw: str) -> CommonCopyDocument:
    if len(raw) > _MAX_CACHED_CHARS:
        return _parse_common_copy(ref, raw)
    return _PARSED_CACHE.get_or_compute((ref, raw), lambda: _parse_common_copy(ref, raw))


def _parse_common_copy(ref: str, raw: str) -> CommonCopyDocument:
    lines = raw.splitlines()
    header, end = _front_matter(ref, lines)

    title = header.get("title")
    if not isinstance(title, str) or not title.strip():
        raise CommonCopyError(f"{ref!r}: front matter is missing a title")

    targets = _targets(ref, header.get("targets"))

    summary = header.get("summary")
    if summary is not None and not isinstance(summary, str):
        raise CommonCopyError(f"{ref!r}: front matter summary must be text")

    kinds = _kinds(ref, targets)
    body = "\n".join(lines[end + 1 :]).strip("\n")
    return CommonCopyDocument(title=title, targets=targets, summary=summary, body=body, kinds=kinds)


def write_missing(root: Path, files: Iterable[tuple[str, str]]) -> tuple[str, ...]:
    """Write each ``(ref, text)`` file the workspace at ``root`` lacks, and name the ones
    written. A file already there is the seller's and is never touched."""
    written: list[str] = []
    for ref, text in files:
        path = root / ref
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            with path.open("xb") as file:
                file.write(text.encode("utf-8"))
        except FileExistsError:
            continue
        written.append(ref)
    return tuple(written)
