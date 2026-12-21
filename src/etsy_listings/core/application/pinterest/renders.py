"""The pin render queue (technical design, *Media and rendering*): one worker thread, started and
stopped with the server, that makes each queued pin's image so the routes that queue it
(``pin add``, ``pin replace``, image changes, fills) return before the render. A pin keeps
``render: pending`` until its image is done, or failed with the reason the review and the
agent's next CLI call show."""

from __future__ import annotations

import logging
from collections import OrderedDict
from collections.abc import Callable
from pathlib import Path

from etsy_listings.core.application.pinterest.config import read_pinterest
from etsy_listings.core.application.worker import Worker
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.layers.renderer import LayerRenderer, shared_renderer
from etsy_listings.core.pinterest.model import Pin, PinMedia, SlidesSource
from etsy_listings.core.pinterest.render import Logo, render_pin
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.pinterest.video import render_slideshow
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

FAILED = (UserFacingError, OSError, ValueError)
"""What a pin that can't be made raises: a refused source, a file gone or unreadable, a path
outside the workspace, the layer renderer's refusal. Anything else is a bug, logged as one."""


class PinRenders(Worker):
    def __init__(
        self, workspace: Workspace, *, renderer: Callable[[], LayerRenderer] = shared_renderer
    ) -> None:
        super().__init__("pin-renders")
        self._workspace = workspace
        self._renderer = renderer
        self._queued: OrderedDict[str, None] = OrderedDict()

    def start(self) -> None:
        self._start_thread()

    def submit(self, pin_id: str) -> None:
        """Queues the pin's render; a pin queued twice renders once, from its latest source."""
        with self._condition:
            if self._stopping:
                return
            self._queued[pin_id] = None
            self._idle.clear()
            self._condition.notify_all()

    def _drop_queued_locked(self) -> None:
        self._queued.clear()

    def _loop(self) -> None:
        while True:
            with self._condition:
                self._condition.wait_for(lambda: bool(self._queued) or self._stopping)
                if self._stopping:
                    self._idle.set()
                    return
                pin_id = self._queued.popitem(last=False)[0]
            try:
                self.render(pin_id)
            except Exception:
                logger.exception("rendering pin %s failed", pin_id)
            with self._condition:
                if not self._queued:
                    self._idle.set()

    def render(self, pin_id: str) -> None:
        """Makes the pin's media now and records the outcome in its ``media``."""
        store = PinterestStore(self._workspace)
        pin = store.pin(pin_id)
        if pin is None:
            return
        try:
            media = self._made(pin)
        except FAILED as exc:
            media = PinMedia(render="failed", render_error=str(exc))
        current = store.pin(pin_id)
        # A source changed meanwhile has queued its own render, whose outcome is the one to keep.
        if current is not None and current.source == pin.source:
            store.put_pin(current.model_copy(update={"media": media}))

    def _made(self, pin: Pin) -> PinMedia:
        """Renders the pin's media: a JPEG, or a slideshow's MP4 and its cover."""
        out = self._workspace.pinterest_media_file(pin.week_id, pin.id)
        logo, renderer = self._logo(), self._renderer()
        if not isinstance(pin.source, SlidesSource):
            render_pin(self._workspace, pin, out, logo=logo, renderer=renderer)
            return PinMedia(file=self._relative(out), render="done")
        video, cover = out.with_suffix(".mp4"), out.with_name(f"{out.stem}-cover.jpg")
        render_slideshow(self._workspace, pin, video, cover, logo=logo, renderer=renderer)
        return PinMedia(file=self._relative(video), cover=self._relative(cover), render="done")

    def _relative(self, path: Path) -> str:
        return path.relative_to(self._workspace.root).as_posix()

    def _logo(self) -> Logo | None:
        """``None`` while the seller has no logo file: the pin goes out without one."""
        src = read_pinterest(self._workspace).model.logo
        file = self._workspace.resolve(src, self._workspace.root)
        return Logo(src, file) if file.is_file() else None
