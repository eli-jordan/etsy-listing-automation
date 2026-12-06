"""The common-copy files a family of messages takes its text from: custom orders' buyer messages
and order follow-ups each read, edit and create their files here, configured by a
:class:`MessageFamily`."""

from __future__ import annotations

import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from importlib import resources
from itertools import count
from pathlib import Path, PurePosixPath
from typing import Final

import yaml

from etsy_listings.core.errors import MissingError, RefusedError, StaleError
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.common_copy import (
    FRONT_MATTER_DELIMITER,
    CommonCopyDocument,
    CommonCopyError,
    CommonCopyTarget,
    parse_common_copy,
    write_missing,
)
from etsy_listings.core.workspace.revisions import (
    ABSENT_REVISION,
    RevisionConflictError,
    read_revisioned,
    replace_if_unchanged,
)
from etsy_listings.core.workspace.workspace import PathEscapesWorkspaceError, Workspace

PLACEHOLDER: Final = re.compile(r"\{([a-z_][a-z0-9_]*)\}")


class MessageFileError(RefusedError): ...


class MessageFileMissingError(MissingError):
    def __init__(self, ref: str) -> None:
        super().__init__(f"{ref}: file not found")


class MessageFileStaleError(StaleError):
    def __init__(self, ref: str) -> None:
        super().__init__(f"{ref} changed on disk, nothing overwritten; reload it first")


@dataclass(frozen=True)
class MessageFamily[K: str]:
    """One family of messages: which common-copy files serve it and how the app edits them.

    A file serves the family when its front matter targets :attr:`target` and one or more of
    :attr:`kinds`. Each kind has a shop default file, which the packaged copy (under
    ``core/application/resources/``, at its path below ``common-copy/``) stands in for until
    ``setup`` writes it."""

    target: CommonCopyTarget
    name: str
    """What one of its files is, in a refusal: "{ref} is not a <name>"."""
    kinds: tuple[K, ...]
    titles: Mapping[K, str]
    """Each kind's title; a created file is titled "<title> <n>"."""
    directory: str
    """Where the app creates the family's files: ``common-copy/<folder>``."""
    default_refs: Mapping[K, str]
    placeholders: frozenset[str]
    """What its messages may name. Buyer messages also fill their listing's questions, so
    each listing edits them through a family that knows those (``dataclasses.replace``)."""
    unknown_placeholder: str
    """The refusal of a placeholder outside the allowed ones, formatted with ``names`` and
    ``known`` (each a comma-separated list of ``{name}``)."""
    shop_default_refusal: str | None
    """The refusal of a save to a shop default, formatted with ``ref``; ``None`` saves it, made
    from the packaged copy while the workspace lacks it."""
    created_summary: Callable[[str], str] | None = None
    """A created file's summary, from its kind's title; ``None`` gives it none."""

    def default_kind(self, ref: str) -> K | None:
        """The kind whose shop default ``ref`` is, if it is one."""
        return next((kind for kind, default in self.default_refs.items() if default == ref), None)

    def default_text(self, kind: K) -> str:
        """The packaged shop default for ``kind``, front matter included."""
        packaged = PurePosixPath(self.default_refs[kind]).relative_to(layout.COMMON_COPY_DIR)
        return (
            resources.files("etsy_listings.core.application.resources")
            .joinpath(*packaged.parts)
            .read_text(encoding="utf-8")
        )

    def default_body(self, kind: K) -> str:
        """The packaged shop default's message, without its front matter."""
        return parse_common_copy(self.default_refs[kind], self.default_text(kind)).body


@dataclass(frozen=True)
class MessageFile[K: str]:
    ref: str
    revision: str
    """What the file's next save must name; ``absent`` while a shop default isn't written."""
    document: CommonCopyDocument
    kinds: tuple[K, ...]
    """The family's kinds among its targets."""
    default_body: str | None
    """A shop default's packaged message, to tell one edited in the workspace; else ``None``."""


def list_files[K: str](family: MessageFamily[K], workspace: Workspace) -> list[MessageFile[K]]:
    """Every file in ``common-copy/`` and the family's folder that serves the family, and each
    shop default the workspace lacks, by ref."""
    shared = [f"{layout.COMMON_COPY_DIR}/{path.name}" for path in workspace.common_copy_files()]
    own = [
        f"{family.directory}/{path.name}" for path in workspace.common_copy_files(family.directory)
    ]
    refs = sorted(set(shared) | set(own) | set(family.default_refs.values()))
    return [file for ref in refs if (file := read_file(family, workspace, ref)) and file.kinds]


def read_file[K: str](
    family: MessageFamily[K], workspace: Workspace, ref: str
) -> MessageFile[K] | None:
    """``ref`` as the family reads it, an unwritten shop default as the packaged copy; ``None``
    when it is missing, unreadable, outside ``common-copy/`` or no file of the family."""
    try:
        source, revision = read_revisioned(workspace.common_copy_file(ref), absent_ok=True)
        document = parse_common_copy(ref, _current_text(family, ref, source))
    except (
        MessageFileMissingError,
        CommonCopyError,
        UnicodeDecodeError,
        PathEscapesWorkspaceError,
    ):
        return None
    if family.target not in document.targets:
        return None
    kinds = tuple(kind for kind in family.kinds if kind in document.targets)
    kind = family.default_kind(ref)
    default = family.default_body(kind) if kind is not None else None
    return MessageFile(ref, revision, document, kinds, default)


def save_file[K: str](
    family: MessageFamily[K],
    workspace: Workspace,
    ref: str,
    *,
    body: str,
    expected_revision: str,
) -> MessageFile[K]:
    """The file's message replaced and its front matter kept. Refused on a placeholder the
    family doesn't fill, a shop default the family doesn't save, a file of no such ref or not
    of the family, or a revision another save replaced."""
    if family.shop_default_refusal is not None and family.default_kind(ref) is not None:
        raise MessageFileError(family.shop_default_refusal.format(ref=ref))
    _refuse_unknown_placeholders(family, body)

    def change(source: bytes) -> bytes:
        text = _current_text(family, ref, source)
        if family.target not in parse_common_copy(ref, text).targets:
            raise MessageFileError(f"{ref} is not a {family.name}")
        return with_body(text, body).encode("utf-8")

    return _replace(family, workspace, ref, expected_revision, change)


def create_file[K: str](
    family: MessageFamily[K],
    workspace: Workspace,
    kind: K,
    *,
    body: str,
) -> MessageFile[K]:
    """``<directory>/<kind>-<n>.md`` holding ``body``, at the first free ``n`` from 2, titled
    after the message. Refused on a placeholder the family doesn't fill."""
    _refuse_unknown_placeholders(family, body)
    for n in count(2):
        ref = f"{family.directory}/{kind}-{n}.md"
        text = with_body(_front_matter(family, kind, n), body).encode("utf-8")
        try:
            return _replace(family, workspace, ref, ABSENT_REVISION, _always(text))
        except MessageFileStaleError:
            continue
    raise AssertionError("count() never ends")


def write_missing_defaults[K: str](family: MessageFamily[K], root: Path) -> tuple[str, ...]:
    """Write each shop default the workspace at ``root`` lacks, and name the ones written. A
    file already there is the seller's and is never touched."""
    return write_missing(
        root, ((family.default_refs[kind], family.default_text(kind)) for kind in family.kinds)
    )


def unknown_placeholders(text: str, known: frozenset[str]) -> list[str]:
    """The placeholders in ``text`` that aren't in ``known``, sorted."""
    return sorted(set(PLACEHOLDER.findall(text)) - known)


def with_body(text: str, body: str) -> str:
    """``text``'s front matter over ``body``."""
    lines = text.splitlines()
    end = lines.index(FRONT_MATTER_DELIMITER, 1)
    front = "\n".join(lines[: end + 1])
    message = body.strip("\n")
    return f"{front}\n{message}\n"


def _always(data: bytes) -> Callable[[bytes], bytes]:
    return lambda _source: data


def _refuse_unknown_placeholders[K: str](family: MessageFamily[K], body: str) -> None:
    known = family.placeholders
    unknown = unknown_placeholders(body, known)
    if unknown:
        raise MessageFileError(
            family.unknown_placeholder.format(names=_braced(unknown), known=_braced(sorted(known)))
        )


def _braced(names: list[str]) -> str:
    return ", ".join(f"{{{name}}}" for name in names)


def _front_matter[K: str](family: MessageFamily[K], kind: K, n: int) -> str:
    title = family.titles[kind]
    header: dict[str, object] = {"title": f"{title} {n}", "targets": [family.target, kind]}
    if family.created_summary is not None:
        header["summary"] = family.created_summary(title)
    front = yaml.safe_dump(header, sort_keys=False, allow_unicode=True).rstrip("\n")
    return f"{FRONT_MATTER_DELIMITER}\n{front}\n{FRONT_MATTER_DELIMITER}\n"


def _current_text[K: str](family: MessageFamily[K], ref: str, source: bytes) -> str:
    if source:
        return source.decode("utf-8-sig")
    kind = family.default_kind(ref)
    if kind is None:
        raise MessageFileMissingError(ref)
    return family.default_text(kind)


def _replace[K: str](
    family: MessageFamily[K],
    workspace: Workspace,
    ref: str,
    expected_revision: str,
    change: Callable[[bytes], bytes],
) -> MessageFile[K]:
    try:
        path = workspace.common_copy_file(ref)
    except PathEscapesWorkspaceError as exc:
        raise MessageFileError(f"{ref!r} is not a file under common-copy/") from exc
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        replace_if_unchanged(path, expected_revision, change, absent_ok=True)
    except RevisionConflictError as exc:
        raise MessageFileStaleError(ref) from exc
    except CommonCopyError as exc:
        raise MessageFileError(str(exc)) from exc
    saved = read_file(family, workspace, ref)
    if saved is None:
        raise MessageFileError(f"{ref} no longer reads as a {family.name}")
    return saved
