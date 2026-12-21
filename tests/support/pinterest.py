"""Pinterest doubles: the render queue rendering on the caller's thread, so a test of the work
that queues a pin (``pin add``, fills, image changes) sees its image as soon as the call returns
(plan, PR 3)."""

from __future__ import annotations

from etsy_listings.core.application.pinterest.renders import PinRenders


class SynchronousPinRenders(PinRenders):
    """Starts no thread: each submitted pin renders before ``submit`` returns."""

    def start(self) -> None:
        pass

    def submit(self, pin_id: str) -> None:
        self.render(pin_id)
