"""The follow-up messages' templates: common-copy files, as the custom orders' buyer messages
are (order follow-ups spec, *Follow-up messages tab*). A file serves a follow-up when its front
matter targets ``follow-up-message`` and the follow-up's kind. ``settings.yaml``'s
``follow_ups.<kind>.ref`` picks the file each message uses, else the shop default,
``common-copy/follow_up_messages/<kind>.md``, which ``setup`` copies in; a workspace without
it drafts from the packaged default."""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass
from importlib import resources
from pathlib import Path
from typing import Final

import yaml

from etsy_listings.core.config.follow_ups import (
    FOLLOW_UP_KINDS,
    FOLLOW_UP_PLACEHOLDERS,
    FOLLOW_UP_TITLES,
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
from etsy_listings.core.workspace.workspace import PathEscapesWorkspaceError, Workspace

logger = logging.getLogger(__name__)

DEFAULT_REFS: Final[dict[FollowUpKind, str]] = {
    kind: f"{layout.FOLLOW_UP_MESSAGES_DIR}/{kind}.md" for kind in FOLLOW_UP_KINDS
}


class TemplateError(RefusedError):
    pass


class TemplateStaleError(StaleError):
    def __init__(self, ref: str) -> None:
        super().__init__(f"{ref} changed on disk, nothing overwritten; reload it first")


@dataclass(frozen=True)
class TemplateFile:
    """One common-copy file a follow-up can take its text from."""

    ref: str
    title: str
    summary: str | None
    kinds: tuple[FollowUpKind, ...]
    """The follow-ups it serves, from its targets."""
    text: str
    revision: str
    """What its next save must name; ``absent`` while a shop default isn't written."""


def default_template_text(kind: FollowUpKind) -> str:
    """The packaged default ``kind`` template, front matter included."""
    return (
        resources.files("etsy_listings.core.application.resources")
        .joinpath("follow_up_messages", f"{kind}.md")
        .read_text(encoding="utf-8")
    )


def default_text(kind: FollowUpKind) -> str:
    """The packaged default's message, without its front matter."""
    return parse_common_copy(DEFAULT_REFS[kind], default_template_text(kind)).body


def template_files(workspace: Workspace) -> list[TemplateFile]:
    """Every common-copy file that serves a follow-up, and each shop default the workspace
    lacks, by ref."""
    shared = [f"{layout.COMMON_COPY_DIR}/{p.name}" for p in workspace.common_copy_files()]
    own = [f"{layout.FOLLOW_UP_MESSAGES_DIR}/{p.name}" for p in workspace.follow_up_message_files()]
    refs = sorted(set(shared) | set(own) | set(DEFAULT_REFS.values()))
    return [file for ref in refs if (file := _read(workspace, ref)) is not None and file.kinds]


def chosen_ref(workspace: Workspace, kind: FollowUpKind) -> str:
    return workspace.capture_settings().follow_ups.message(kind).ref or DEFAULT_REFS[kind]


def template_text(workspace: Workspace, kind: FollowUpKind) -> str:
    """The text a ``kind`` message is drafted from: its chosen file's, else the packaged
    default's when that file can't be read."""
    ref = chosen_ref(workspace, kind)
    found = _read(workspace, ref)
    if found is None:
        logger.warning("follow-up %s: %s can't be read; drafting from the default", kind, ref)
        return default_text(kind)
    return found.text


def save_file(workspace: Workspace, ref: str, *, text: str, expected_revision: str) -> TemplateFile:
    """The file's text replaced and its front matter kept; a shop default not yet written is
    made from the packaged one. Refused on a placeholder no follow-up fills, a file that is no
    follow-up message, or a revision another save replaced."""
    _refuse_unknown_placeholders(text)

    def change(source: bytes) -> bytes:
        current = _current(ref, source)
        _require_follow_up(ref, current)
        return _with_body(current, text).encode("utf-8")

    return _replace(workspace, ref, expected_revision, change)


def create_file(workspace: Workspace, kind: FollowUpKind, *, text: str) -> TemplateFile:
    """``common-copy/follow_up_messages/<kind>-<n>.md`` holding ``text``, at the first free
    ``n`` from 2, titled after the message."""
    _refuse_unknown_placeholders(text)
    n = 2
    while workspace.common_copy_file(_numbered(kind, n)).exists():
        n += 1
    ref = _numbered(kind, n)
    header = {
        "title": f"{FOLLOW_UP_TITLES[kind]} {n}",
        "targets": [FOLLOW_UP_MESSAGE_TARGET, kind],
        "summary": f"The shop's own {FOLLOW_UP_TITLES[kind].lower()} message.",
    }
    front = yaml.safe_dump(header, sort_keys=False, allow_unicode=True).rstrip("\n")
    document = f"{FRONT_MATTER_DELIMITER}\n{front}\n{FRONT_MATTER_DELIMITER}\n{text.strip()}\n"
    return _replace(workspace, ref, "absent", lambda _source: document.encode("utf-8"))


def copy_default_follow_up_messages(root: Path) -> tuple[str, ...]:
    """Write each default template the workspace at ``root`` lacks, and name the ones written.
    A template already there is the seller's and is never touched."""
    return write_missing(
        root, ((DEFAULT_REFS[k], default_template_text(k)) for k in FOLLOW_UP_KINDS)
    )


def _numbered(kind: FollowUpKind, n: int) -> str:
    return f"{layout.FOLLOW_UP_MESSAGES_DIR}/{kind}-{n}.md"


def _read(workspace: Workspace, ref: str) -> TemplateFile | None:
    try:
        source, revision = read_revisioned(workspace.common_copy_file(ref), absent_ok=True)
        document = parse_common_copy(ref, _current(ref, source))
    except (TemplateError, CommonCopyError, UnicodeDecodeError, PathEscapesWorkspaceError):
        return None
    if FOLLOW_UP_MESSAGE_TARGET not in document.targets:
        return None
    kinds = tuple(k for k in FOLLOW_UP_KINDS if k in document.targets)
    return TemplateFile(ref, document.title, document.summary, kinds, document.body, revision)


def _current(ref: str, source: bytes) -> str:
    """The file's text; a shop default not yet written reads as the packaged one."""
    if source:
        return source.decode("utf-8-sig")
    kind = next((k for k, default in DEFAULT_REFS.items() if default == ref), None)
    if kind is None:
        raise TemplateError(f"{ref} doesn't exist")
    return default_template_text(kind)


def _require_follow_up(ref: str, text: str) -> None:
    try:
        document = parse_common_copy(ref, text)
    except CommonCopyError as exc:
        raise TemplateError(str(exc)) from exc
    if FOLLOW_UP_MESSAGE_TARGET not in document.targets:
        raise TemplateError(f"{ref} is not a follow-up message")


def _with_body(text: str, body: str) -> str:
    lines = text.splitlines()
    end = lines.index(FRONT_MATTER_DELIMITER, 1)
    front = "\n".join(lines[: end + 1])
    return f"{front}\n{body.strip(chr(10))}\n"


def _replace(
    workspace: Workspace, ref: str, expected_revision: str, change: Callable[[bytes], bytes]
) -> TemplateFile:
    try:
        path = workspace.common_copy_file(ref)
    except PathEscapesWorkspaceError as exc:
        raise TemplateError(f"{ref!r} is not a file under common-copy/") from exc
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        replace_if_unchanged(path, expected_revision, change, absent_ok=True)
    except RevisionConflictError as exc:
        raise TemplateStaleError(ref) from exc
    saved = _read(workspace, ref)
    if saved is None:
        raise TemplateError(f"{ref} no longer reads as a follow-up message")
    return saved


def _refuse_unknown_placeholders(text: str) -> None:
    unknown = sorted(set(PLACEHOLDER_PATTERN.findall(text)) - set(FOLLOW_UP_PLACEHOLDERS))
    if unknown:
        names = ", ".join(f"{{{name}}}" for name in unknown)
        raise TemplateError(f"no follow-up fills {names}")
