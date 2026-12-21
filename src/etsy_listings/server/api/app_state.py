"""The typed services ``create_app`` keeps on the untyped ``app.state``."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING

from fastapi import BackgroundTasks, Request

from etsy_listings.core.ai.proposals import ProposalStore
from etsy_listings.core.application.ai.coordinator import AiCoordinator
from etsy_listings.core.application.backup_coordinator import BackupCoordinator
from etsy_listings.core.application.dependencies import ClientFactories, ContextFactory
from etsy_listings.core.application.deploy.deployments import Deployments
from etsy_listings.core.application.job_gate import JobGate
from etsy_listings.core.application.pinterest.renders import PinRenders
from etsy_listings.core.application.position_coverage import (
    cover_recalibrated,
    cover_widened_limits,
)
from etsy_listings.core.application.preparation.coordinator import Preparations
from etsy_listings.core.application.scene_warming import SceneWarmer
from etsy_listings.core.application.scheduler import Scheduler
from etsy_listings.core.batches import BatchStore, StagingStore
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.push.devices import DeviceStore
from etsy_listings.core.push.sender import PushSender
from etsy_listings.core.render.positions import PositionLimits
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.request_timing import UnclaimedRequests

if TYPE_CHECKING:
    from etsy_listings.server.api.simulator import SimulatorMode


@dataclass
class Services:
    """What ``create_app`` makes once per app; routes read it with :func:`services`."""

    workspace: Workspace
    preparations: Preparations
    deployments: Deployments
    job_gate: JobGate
    backups: BackupCoordinator
    context_factory: ContextFactory
    clients: ClientFactories
    ai: AiCoordinator
    staging_store: StagingStore
    batch_store: BatchStore
    proposal_store: ProposalStore
    scene_warmer: SceneWarmer
    scheduler: Scheduler
    extension_dir: Path
    simulator: SimulatorMode | None
    """Set only on a server ``etsy-listings simulator`` started."""
    push_devices: DeviceStore
    push_sender: PushSender
    unclaimed_requests: UnclaimedRequests
    pin_renders: PinRenders
    pin_t3: T3Client
    """The pin weeks' T3 Code: the remake route sends its turns, as the jobs send theirs."""


def services(request: Request) -> Services:
    found: Services = request.app.state.services
    return found


def workspace(request: Request) -> Workspace:
    return services(request).workspace


@dataclass(frozen=True)
class AfterResponse:
    """Preparation work a request starts. Coverage is queued to run once the
    response has gone, so a slow template scan never holds it."""

    preparations: Preparations
    background: BackgroundTasks

    def cover_recalibrated(self, template: str) -> None:
        self.background.add_task(cover_recalibrated, self.preparations, template)

    def cover_widened(self, saved: PositionLimits, limits: PositionLimits) -> None:
        self.background.add_task(cover_widened_limits, self.preparations, saved, limits)


def after_response(request: Request, background: BackgroundTasks) -> AfterResponse:
    return AfterResponse(services(request).preparations, background)
