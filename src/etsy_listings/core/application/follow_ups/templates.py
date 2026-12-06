"""The follow-up messages' templates: common-copy files, one per message,
``common-copy/follow_up_messages/<kind>.md``, as the custom orders' buyer messages are
(order follow-ups spec, *Follow-up messages tab*). ``setup`` copies the packaged defaults in;
a workspace without a file uses its packaged default until the seller saves one. Whether each
message is sent, the check-in's delay and the signature stay in ``settings.yaml``."""

from __future__ import annotations

from dataclasses import dataclass
from importlib import resources
from pathlib import Path
from typing import Final

from etsy_listings.core.config.follow_ups import (
    FOLLOW_UP_KINDS,
    FOLLOW_UP_PLACEHOLDERS,
    PLACEHOLDER_PATTERN,
    FollowUpKind,
)
from etsy_listings.core.errors import RefusedError, StaleError
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.common_copy import (
    FOLLOW_UP_MESSAGE_TARGET,
    FRONT_MATTER_DELIMITER,
    CommonCopyError,
    parse_common_copy,
    write_missing,
)
from etsy_listings.core.workspace.revisions import (
    RevisionConflictError,
    read_revisioned,
    replace_if_unchanged,
)
from etsy_listings.core.workspace.workspace import Workspace

TEMPLATE_REFS: Final[dict[FollowUpKind, str]] = {
    kind: f"{layout.FOLLOW_UP_MESSAGES_DIR}/{kind}.md" for kind in FOLLOW_UP_KINDS
}


class TemplateError(RefusedError):
    pass


class TemplateStaleError(StaleError):
    def __init__(self, ref: str) -> None:
        super().__init__(f"{ref} changed on disk, nothing overwritten; reload it first")


@dataclass(frozen=True)
class Template:
    kind: FollowUpKind
    ref: str
    text: str
    """The message's template: the file's body, or the packaged default's without a file."""
    default_text: str
    revision: str
    """What a save must name: the file's, ``absent`` without one."""


def default_template_text(kind: FollowUpKind) -> str:
    """The packaged default ``kind`` template, front matter included."""
    return (
        resources.files("etsy_listings.core.application.resources")
        .joinpath("follow_up_messages", f"{kind}.md")
        .read_text(encoding="utf-8")
    )


def template(workspace: Workspace, kind: FollowUpKind) -> Template:
    ref = TEMPLATE_REFS[kind]
    source, revision = read_revisioned(workspace.common_copy_file(ref), absent_ok=True)
    default = _body(ref, default_template_text(kind))
    text = _body(ref, source.decode("utf-8-sig")) if source else default
    return Template(kind, ref, text, default, revision)


def template_text(workspace: Workspace, kind: FollowUpKind) -> str:
    """The text a ``kind`` message is drafted from."""
    return template(workspace, kind).text


def save_template(
    workspace: Workspace, kind: FollowUpKind, *, text: str, expected_revision: str
) -> Template:
    """The file's text replaced and its front matter kept, written from the packaged default's
    front matter when there is no file yet. Refused on a placeholder no follow-up fills, or a
    revision another save replaced."""
    _refuse_unknown_placeholders(text)
    ref = TEMPLATE_REFS[kind]
    path = workspace.common_copy_file(ref)
    path.parent.mkdir(parents=True, exist_ok=True)

    def change(source: bytes) -> bytes:
        current = source.decode("utf-8-sig") if source else default_template_text(kind)
        return _with_body(ref, current, text).encode("utf-8")

    try:
        replace_if_unchanged(path, expected_revision, change, absent_ok=True)
    except RevisionConflictError as exc:
        raise TemplateStaleError(ref) from exc
    return template(workspace, kind)


def copy_default_follow_up_messages(root: Path) -> tuple[str, ...]:
    """Write each default template the workspace at ``root`` lacks, and name the ones written.
    A template already there is the seller's and is never touched."""
    return write_missing(
        root, ((TEMPLATE_REFS[k], default_template_text(k)) for k in FOLLOW_UP_KINDS)
    )


def _body(ref: str, text: str) -> str:
    try:
        document = parse_common_copy(ref, text)
    except CommonCopyError as exc:
        raise TemplateError(str(exc)) from exc
    if FOLLOW_UP_MESSAGE_TARGET not in document.targets:
        raise TemplateError(f"{ref} is not a follow-up message")
    return document.body


def _with_body(ref: str, text: str, body: str) -> str:
    _body(ref, text)
    lines = text.splitlines()
    end = lines.index(FRONT_MATTER_DELIMITER, 1)
    front = "\n".join(lines[: end + 1])
    return f"{front}\n{body.strip(chr(10))}\n"


def _refuse_unknown_placeholders(text: str) -> None:
    unknown = sorted(set(PLACEHOLDER_PATTERN.findall(text)) - set(FOLLOW_UP_PLACEHOLDERS))
    if unknown:
        names = ", ".join(f"{{{name}}}" for name in unknown)
        raise TemplateError(f"no follow-up fills {names}")
