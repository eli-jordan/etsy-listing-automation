"""How a core refusal category (``core/errors.py``) surfaces over HTTP."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from etsy_listings.core.application.common_media import CommonMediaClashError
from etsy_listings.core.application.refusals import (
    DocumentRevisionConflictError,
    InvalidDocumentEditError,
)
from etsy_listings.core.errors import ConflictError, MissingError, RefusedError, StaleError
from etsy_listings.core.workspace.workspace import InvalidNameError

REFUSAL_STATUS: Mapping[type[Exception], int] = {
    InvalidNameError: 400,
    MissingError: 404,
    ConflictError: 409,
    StaleError: 412,
    RefusedError: 422,
}
"""Each refusal category (``core/errors.py``) as the status it surfaces as.

The one place a core refusal becomes a status code, so a route only lets it
through. Core declares the category and never a code (ADR-0052).

* ``400``: a name from a URL or a body that the server will not take as a name
  -- not a single path segment (ADR-0013 makes that a security boundary, so
  the refusal belongs to ``Workspace``), or reserved.
* ``404``: what the request names is not there.
* ``409``: the request is fine, but what the workspace holds now forbids it.
* ``412``: the request was made against a revision that has since changed;
  reload and ask again.
* ``422``: the request's own content cannot be taken.

The detail is the refusal's message: a ``UserFacingError``'s message is the
whole of what should reach a reader. A refusal that carries more than a
sentence keeps ``detail`` and adds its extra beside it: a run conflict's
``active_run``, an upload clash's ``suggestion`` and ``used_by``, a staging
refusal's ``remedy``, a save's ``field_errors``
and a backup refusal's ``connect_from``. A save answers its own refusal
(:func:`save_refused`), with :func:`refusal_status`.
Starlette picks a handler by walking the exception's MRO, so a class answers as
the first category among its bases."""


def refusal_status(refusal: Exception) -> int:
    """The status a route answering ``refusal`` itself gives it, found the way
    Starlette finds a handler."""
    for category in type(refusal).__mro__:
        if category in REFUSAL_STATUS:
            return REFUSAL_STATUS[category]
    raise TypeError(f"{type(refusal).__name__} is not a refusal category")


class Refusal(BaseModel):
    """A refusal :data:`REFUSAL_STATUS` answers: ``detail`` is its message."""

    detail: str


class RunConflict(Refusal):
    """A ``409`` from starting a run: ``active_run`` already holds what it
    asked for, so the client reattaches to it rather than retrying."""

    active_run: str


class UploadClash(Refusal):
    """A ``409`` from Upload new: ``common-media/`` already has a different picture under
    ``name``. ``suggestion`` is a free name, ``used_by`` the listings showing the one there."""

    name: str
    suggestion: str
    used_by: int


class StagingRefusal(Refusal):
    """A ``422`` for an upload refused before staging: ``detail`` says what was
    wrong, ``remedy`` what to do about it."""

    remedy: str


class SaveRefusal(Refusal):
    """Why a document save wrote nothing: a ``412`` when the file changed since
    the page read it (reload), a ``422`` for an edit it refuses."""

    field_errors: dict[str, str] = Field(default_factory=dict)
    """Each refused field, by the path the page sent it under, with its reason."""


class BackupRefusal(SaveRefusal):
    """A backup set-up's, create's or connect's refusal: a save's, plus a
    ``409`` for a folder that holds files or a repository's copy."""

    connect_from: str | None = None
    """Create refused because this destination holds a repository's copy:
    connect it instead."""


def run_conflict(active_run: str, detail: str) -> JSONResponse:
    """The ``409`` naming the run to reattach to."""
    conflict = RunConflict(detail=detail, active_run=active_run)
    return JSONResponse(status_code=409, content=conflict.model_dump())


def upload_clash(clash: CommonMediaClashError) -> JSONResponse:
    """The ``409`` naming the free name and how many listings show the taken one."""
    body = UploadClash(
        detail=str(clash), name=clash.name, suggestion=clash.suggestion, used_by=clash.used_by
    )
    return JSONResponse(status_code=409, content=body.model_dump())


def refusals(described: Mapping[int, str]) -> dict[int | str, dict[str, Any]]:
    """A route's ``responses=`` for the refusals it lets through, each status
    with what it means there."""
    return {status: {"model": Refusal, "description": text} for status, text in described.items()}


SAVE_REFUSALS: dict[int | str, dict[str, Any]] = {
    412: {"model": SaveRefusal, "description": "The file changed since the `If-Match` revision"},
    422: {"model": SaveRefusal, "description": "An edit it refuses"},
}


def save_refused(
    exc: DocumentRevisionConflictError | InvalidDocumentEditError, paths: Mapping[str, str]
) -> JSONResponse:
    """``paths``: each patch field to the file key it writes. A field error names the patch
    path it answers (``weights.reviews`` for ``market_seo.weights.reviews``), so the page
    matches it to its own change; a key no field writes keeps its file name."""
    if isinstance(exc, DocumentRevisionConflictError):
        refusal = SaveRefusal(detail=str(exc))
    else:
        errors = {_patch_path(key, paths): message for key, message in exc.field_errors.items()}
        refusal = SaveRefusal(detail=str(exc), field_errors=errors)
    return JSONResponse(status_code=refusal_status(exc), content=refusal.model_dump())


def _patch_path(key: str, paths: Mapping[str, str]) -> str:
    for field, file_key in paths.items():
        if key == file_key or key.startswith(f"{file_key}."):
            return field + key[len(file_key) :]
    return key
