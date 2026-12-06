"""The follow-up messages' files: common copy, as the custom orders' buyer messages are (order
follow-ups spec, *Follow-up messages tab*). ``settings.yaml``'s ``follow_ups.<kind>.ref`` picks
the file each message uses, else the shop default, ``common-copy/follow_up_messages/<kind>.md``,
which ``setup`` copies in; a workspace without it drafts from the packaged default."""

from __future__ import annotations

import logging
from typing import Final

from etsy_listings.core.application.message_files import MessageFamily, read_file
from etsy_listings.core.config.follow_ups import (
    FOLLOW_UP_KINDS,
    FOLLOW_UP_PLACEHOLDERS,
    FOLLOW_UP_TITLES,
    FollowUpKind,
)
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.common_copy import FOLLOW_UP_MESSAGE_TARGET
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

FOLLOW_UP_MESSAGES: Final = MessageFamily(
    target=FOLLOW_UP_MESSAGE_TARGET,
    name="follow-up message",
    kinds=FOLLOW_UP_KINDS,
    titles=FOLLOW_UP_TITLES,
    directory=layout.FOLLOW_UP_MESSAGES_DIR,
    default_refs={kind: f"{layout.FOLLOW_UP_MESSAGES_DIR}/{kind}.md" for kind in FOLLOW_UP_KINDS},
    placeholders=frozenset(FOLLOW_UP_PLACEHOLDERS),
    unknown_placeholder="no follow-up fills {names}",
    shop_default_refusal=None,
    created_summary=lambda title: f"The shop's own {title.lower()} message.",
)


def chosen_ref(workspace: Workspace, kind: FollowUpKind) -> str:
    ref = workspace.capture_settings().follow_ups.message(kind).ref
    return ref or FOLLOW_UP_MESSAGES.default_refs[kind]


def template_text(workspace: Workspace, kind: FollowUpKind) -> str:
    """The text a ``kind`` message is drafted from: its chosen file's, else the packaged
    default's when that file can't be read."""
    ref = chosen_ref(workspace, kind)
    found = read_file(FOLLOW_UP_MESSAGES, workspace, ref)
    if found is None:
        logger.warning("follow-up %s: %s can't be read; drafting from the default", kind, ref)
        return FOLLOW_UP_MESSAGES.default_body(kind)
    return found.document.body
