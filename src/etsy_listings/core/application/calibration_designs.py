"""The calibrator's uploaded test designs, kept in the workspace's
``test-designs/``."""

from __future__ import annotations

from pathlib import Path

from etsy_listings.core.application.uploads import picture_format, plain_stem
from etsy_listings.core.errors import MissingError
from etsy_listings.core.workspace.workspace import Workspace


def save_uploaded_design(workspace: Workspace, filename: str, payload: bytes) -> str:
    destination = workspace.test_design_file(plain_stem(filename))
    picture_format(payload)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(payload)
    return destination.stem


def uploaded_design(workspace: Workspace, design: str) -> Path:
    path = workspace.test_design_file(design)
    if not path.is_file():
        raise MissingError(f"unknown test design {design!r}")
    return path
