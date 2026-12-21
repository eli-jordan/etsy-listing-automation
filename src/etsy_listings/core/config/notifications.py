"""Admin → Notifications: which pushes go to the seller's devices, and when the roll-up does."""

from __future__ import annotations

import re

from pydantic import BaseModel, ConfigDict, field_validator

_HH_MM = re.compile(r"([01][0-9]|2[0-3]):[0-5][0-9]")


class NotificationsSettings(BaseModel):
    """Every device gets the same pushes. A kind switched off still counts in the badge."""

    model_config = ConfigDict(extra="forbid", frozen=True, use_attribute_docstrings=True)

    orders: bool = True
    """Orders that need the seller."""
    follow_ups: bool = True
    """Follow-up messages that are due."""
    alerts: bool = True
    """Shop alerts: syncing, messages, the Etsy sign-in and backups."""
    pinterest: bool = True
    """Weekly Pinterest pins: next week's pins ready, the Sunday reminder of pins still to review,
    a pin that didn't post, and a turn the agent couldn't finish."""
    rollup: bool = True
    """The morning roll-up."""
    rollup_time: str = "10:00"
    """When the roll-up goes, as 24-hour ``HH:MM`` in the PC's time zone."""

    @field_validator("rollup_time")
    @classmethod
    def twenty_four_hour(cls, value: str) -> str:
        if not _HH_MM.fullmatch(value):
            raise ValueError("give a 24-hour time such as 07:30")
        return value
