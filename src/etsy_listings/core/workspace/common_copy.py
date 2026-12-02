from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Final, Literal, get_args

import yaml

from etsy_listings.core.config.custom_designs import BUYER_MESSAGE_KINDS, BuyerMessageKind

FRONT_MATTER_DELIMITER = "---"
CommonCopyTarget = Literal["description", "buyer-message"]
"""What a file can be used as: a listing's description body, or a buyer
message template (customizable designs technical design, *Buyer message
templates*). A file is usable only as the targets it names."""
DESCRIPTION_TARGET: Final = "description"
BUYER_MESSAGE_TARGET: Final = "buyer-message"
TARGETS: Final[tuple[CommonCopyTarget, ...]] = get_args(CommonCopyTarget)


class CommonCopyError(ValueError): ...


@dataclass(frozen=True)
class CommonCopyDocument:
    title: str
    targets: tuple[str, ...]
    summary: str | None
    body: str
    message: BuyerMessageKind | None = None
    """Which buyer message this is; set exactly when it targets ``buyer-message``."""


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
        header = yaml.safe_load("\n".join(lines[1:end])) or {}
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
            f"{ref!r}: does not target {DESCRIPTION_TARGET!r} or {BUYER_MESSAGE_TARGET!r} "
            f"(targets: {', '.join(targets) or 'none'})"
        )
    return targets


def _message(ref: str, targets: tuple[str, ...], raw: object) -> BuyerMessageKind | None:
    if BUYER_MESSAGE_TARGET not in targets:
        if raw is not None:
            raise CommonCopyError(
                f"{ref!r}: front matter has a message kind but does not target "
                f"{BUYER_MESSAGE_TARGET!r}"
            )
        return None
    for kind in BUYER_MESSAGE_KINDS:
        if raw == kind:
            return kind
    kinds = ", ".join(BUYER_MESSAGE_KINDS)
    if raw is None:
        raise CommonCopyError(f"{ref!r}: a buyer message needs a message kind: one of {kinds}")
    raise CommonCopyError(f"{ref!r}: message {raw!r} is not one of {kinds}")


def require_target(ref: str, document: CommonCopyDocument, target: CommonCopyTarget) -> None:
    if target not in document.targets:
        raise CommonCopyError(
            f"{ref!r}: does not target {target!r} (targets: {', '.join(document.targets)})"
        )


def parse_common_copy(ref: str, raw: str) -> CommonCopyDocument:
    lines = raw.splitlines()
    header, end = _front_matter(ref, lines)

    title = header.get("title")
    if not isinstance(title, str) or not title.strip():
        raise CommonCopyError(f"{ref!r}: front matter is missing a title")

    targets = _targets(ref, header.get("targets"))

    summary = header.get("summary")
    if summary is not None and not isinstance(summary, str):
        raise CommonCopyError(f"{ref!r}: front matter summary must be text")

    message = _message(ref, targets, header.get("message"))
    body = "\n".join(lines[end + 1 :]).strip("\n")
    return CommonCopyDocument(
        title=title, targets=targets, summary=summary, body=body, message=message
    )
