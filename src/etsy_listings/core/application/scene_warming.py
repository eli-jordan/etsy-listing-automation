from __future__ import annotations

import logging
from collections import OrderedDict
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from functools import partial

from etsy_listings.core.application.job_gate import JobGate, Ticket
from etsy_listings.core.application.listing_reads import listing_scenes
from etsy_listings.core.application.orders.proofs import colour_slug, proof_mockup
from etsy_listings.core.application.position_fit_pruning import prune_position_fits
from etsy_listings.core.application.receipts.shown import waiting_on_seller
from etsy_listings.core.application.scene_previews import (
    DISK_IMAGES,
    RenderedScene,
    SceneLayers,
    remembered_scene,
    saved_scene,
)
from etsy_listings.core.application.worker import Worker
from etsy_listings.core.clock import utc_now
from etsy_listings.core.config.listing import TemplateMediaEntry
from etsy_listings.core.config.media import SampleChoice, SceneId, entry_scene
from etsy_listings.core.config.template_positions import layer_boxes
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.imaging.cutout import printable
from etsy_listings.core.orders import OrderStore, transitions
from etsy_listings.core.orders.mockup_watch import watch_mockups
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import ORDER_DESIGN_REF, Workspace

logger = logging.getLogger(__name__)

SKIPPED = (UserFacingError, ValueError, OSError)
"""What a scene that cannot be composed raises: the preview endpoint's
refusals (a template unprepared, missing or of another kind, a listing or an
order gone or not loading), an unusable design, a file deleted in between.
Anything else is a bug, logged as one."""

Subject = str | int
"""What is asked for: a listing by its name, or a custom order by its receipt."""


def gallery_scenes(workspace: Workspace, name: str) -> list[SceneId]:
    """Each distinct scene once, as the render stage draws them."""
    listing = workspace.load_listing(name)
    scenes = (
        entry_scene(entry, listing.kind)
        for entry in listing.media
        if isinstance(entry, TemplateMediaEntry)
    )
    return list(dict.fromkeys(scenes))


def warm_scene(
    workspace: Workspace, name: str, template: str, colour: str | None, sample: SampleChoice | None
) -> RenderedScene | None:
    listing = listing_scenes(workspace, name)
    picture = saved_scene(
        workspace,
        template,
        SceneLayers(colour, listing.artwork(sample), listing.boxes(template)),
        size="full",
        images=DISK_IMAGES,
    )
    return picture if isinstance(picture, RenderedScene) else None


def order_versions(workspace: Workspace, receipt: int) -> list[str]:
    """The order's versions, the one its page shows first; none once it is cancelled."""
    order = OrderStore(workspace).require_custom(receipt)
    if transitions.was_cancelled(order):
        return []
    return sorted((v.id for v in order.versions), key=lambda name: name != order.current_version)


def version_scene(
    workspace: Workspace, receipt: int, version: str
) -> tuple[str, SceneLayers] | None:
    """The template and layers ``GET /api/mockup-preview`` finds at the address the order page
    gives it for ``version``; ``None`` for an order with no mockup."""
    order = OrderStore(workspace).require_custom(receipt)
    mockup = proof_mockup(workspace, order)
    if mockup is None:
        return None
    file = f"{layout.ORDER_VERSIONS_DIR}/{version}.png"
    design = printable(
        workspace.mockup_design(f"{ORDER_DESIGN_REF}/{receipt}/{file}"),
        workspace.mockup_cutouts_dir(),
    )
    positions = {} if mockup.position is None else {mockup.template: mockup.position}
    return mockup.template, SceneLayers(
        colour_slug(workspace, order.variant.colour),
        lambda _colour: design,
        layer_boxes(positions, mockup.template),
    )


def warm_version(workspace: Workspace, receipt: int, version: str) -> None:
    """The version's mockup at full size, stored under the identity previews look up."""
    scene = version_scene(workspace, receipt, version)
    if scene is not None:
        remembered_scene(workspace, *scene, images=DISK_IMAGES)


def orders_waiting(workspace: Workspace) -> list[int]:
    """The orders in *Needs you* with a version to show."""
    waiting = (shown.receipt for shown in waiting_on_seller(workspace, now=utc_now()))
    return [found.receipt for found in waiting if found.order and found.order.versions]


@dataclass
class _Drawn:
    """How far a listing's scenes are drawn, for one state of its pictures. A scene that failed
    isn't in ``scenes``, so the next request for that state tries it again."""

    state: str | None
    scenes: set[tuple[object, ...]] = field(default_factory=set)
    finished: bool = False


class SceneWarmer(Worker):
    def __init__(  # noqa: PLR0913 -- every argument after the workspace is a test seam with a default
        self,
        workspace: Workspace,
        *,
        scenes: Callable[[Workspace, str], list[SceneId]] = gallery_scenes,
        warm: Callable[[Workspace, str, str, str | None, SampleChoice | None], object] = warm_scene,
        warm_version: Callable[[Workspace, int, str], object] = warm_version,
        waiting: Callable[[Workspace], Iterable[int]] = orders_waiting,
        prune: Callable[[Workspace], object] = prune_position_fits,
        gate: JobGate | None = None,
    ) -> None:
        super().__init__("scene-warmer")
        self._workspace = workspace
        self._gate = gate if gate is not None else JobGate()
        self._scenes = scenes
        self._warm = warm
        self._warm_version = warm_version
        self._waiting = waiting
        self._prune = prune
        self._queued: OrderedDict[Subject, str | None] = OrderedDict()
        """With the state of its pictures, where the request named one."""
        self._drawing: tuple[Subject, str | None] | None = None
        self._drawn: dict[Subject, _Drawn] = {}
        """Only for requests that named a state."""
        self._unwatch: Callable[[], None] = lambda: None

    def start(self) -> None:
        self._idle.clear()  # until the startup prune is done
        self._unwatch = watch_mockups(self._workspace, self.request_order)
        self._start_thread()

    def stop(self, *, timeout: float = 10.0) -> None:
        self._unwatch()
        super().stop(timeout=timeout)

    def _drop_queued_locked(self) -> None:
        self._queued.clear()

    def request(self, name: str) -> None:
        self._enqueue(name)

    def request_ahead(self, states: dict[str, str]) -> None:
        """Listings a page is about to show, in that order and before any other, each with a token
        for the state of its pictures. A page asks again and again, so each scene is drawn once
        for one state, and a listing being drawn starts over only if its pictures changed."""
        with self._condition:
            if self._stopping:
                return
            for name, state in reversed(states.items()):
                if self._needs_drawing_locked(name, state):
                    self._queued[name] = state
                    self._queued.move_to_end(name, last=False)
            if self._queued:
                self._idle.clear()
                self._condition.notify_all()

    def _needs_drawing_locked(self, name: str, state: str) -> bool:
        if self._drawing is not None and self._drawing[0] == name:
            return self._drawing[1] not in (None, state)
        drawn = self._drawn.get(name)
        return drawn is None or drawn.state != state or not drawn.finished

    def request_order(self, receipt: int) -> None:
        """Every version of the order on its mockup, ahead of any listing. Asked by whatever
        stores a version or changes the mockup, through ``watch_mockups``."""
        self._enqueue(receipt)

    def _enqueue(self, subject: Subject) -> None:
        with self._condition:
            if self._stopping:
                return
            self._queued.setdefault(subject)
            self._idle.clear()
            self._condition.notify_all()

    def _loop(self) -> None:
        startup = self._gate.wait_admit("Pruning position fits")
        if startup is not None:
            with startup:
                self._request_waiting_orders()
                self._settle()
        while True:
            next_job = self._take()
            if next_job is None:
                with self._condition:
                    self._idle.set()
                return
            subject, state, ticket = next_job
            with ticket:
                try:
                    self._draw(subject, state)
                except Exception:
                    logger.exception("warming %s failed", _named(subject))
                with self._condition:
                    self._drawing = None
                self._settle()

    def _request_waiting_orders(self) -> None:
        """What a stop between saving a version and drawing it left undone."""
        try:
            for receipt in self._waiting(self._workspace):
                self.request_order(receipt)
        except Exception:
            logger.exception("finding the orders waiting to be drawn failed")

    def _take(self) -> tuple[Subject, str | None, Ticket] | None:
        while True:
            with self._condition:
                self._condition.wait_for(lambda: bool(self._queued) or self._stopping)
                if self._stopping:
                    return None
                subject = self._first_locked()
            ticket = self._gate.wait_admit(_job(subject))
            if ticket is None:
                return None
            with self._condition:
                # An order may have come in ahead of the listing this ticket names.
                if self._queued and not self._stopping and self._first_locked() == subject:
                    state = self._queued.pop(subject)
                    self._drawing = subject, state
                    return subject, state, ticket
            ticket.release()

    def _first_locked(self) -> Subject:
        orders = (subject for subject in self._queued if isinstance(subject, int))
        return next(orders, next(iter(self._queued)))

    def _settle(self) -> None:
        with self._condition:
            if self._queued:
                return
        try:
            self._prune(self._workspace)
        except Exception:
            logger.exception("pruning position fits failed")
        with self._condition:
            if not self._queued:
                self._idle.set()

    def _draw(self, subject: Subject, state: str | None) -> None:
        try:
            pictures = self._pictures(subject)
        except SKIPPED as exc:
            logger.debug("not warming %s: %s", _named(subject), exc)
            return
        drawn = self._so_far(subject, state)
        for draw in pictures:
            with self._condition:
                if self._stopping or subject in self._queued:
                    return
            scene = draw.args[2:]
            if scene in drawn.scenes:
                continue
            try:
                draw()
                drawn.scenes.add(scene)
            except SKIPPED as exc:
                logger.debug("not warming %s of %s: %s", scene, _named(subject), exc)
        with self._condition:
            drawn.finished = len(drawn.scenes) == len(pictures)

    def _so_far(self, subject: Subject, state: str | None) -> _Drawn:
        if state is None:
            return _Drawn(state)
        with self._condition:
            drawn = self._drawn.get(subject)
            if drawn is None or drawn.state != state:
                drawn = self._drawn[subject] = _Drawn(state)
            return drawn

    def _pictures(self, subject: Subject) -> list[partial[object]]:
        """Each picture of ``subject``, drawn when called."""
        workspace = self._workspace
        if isinstance(subject, int):
            versions = order_versions(workspace, subject)
            return [partial(self._warm_version, workspace, subject, name) for name in versions]
        scenes = self._scenes(workspace, subject)
        return [partial(self._warm, workspace, subject, *scene) for scene in scenes]


def _job(subject: Subject) -> str:
    if isinstance(subject, int):
        return f"Drawing order {subject}'s mockups"
    return f"Scene warming for {subject}"


def _named(subject: Subject) -> str:
    return f"order {subject}" if isinstance(subject, int) else f"listing {subject!r}"
