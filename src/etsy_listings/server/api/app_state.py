"""Typed reads of what ``create_app`` keeps on the untyped ``app.state``."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING

from fastapi import BackgroundTasks, Request

from etsy_listings.core.application.backup_coordinator import BackupCoordinator
from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.job_gate import JobGate
from etsy_listings.core.application.position_coverage import (
    cover_recalibrated,
    cover_widened_limits,
)
from etsy_listings.core.application.preparation.coordinator import Preparations
from etsy_listings.core.application.scheduler import Scheduler
from etsy_listings.core.batches import BatchStore, StagingStore
from etsy_listings.core.push.devices import DeviceStore
from etsy_listings.core.push.sender import PushSender
from etsy_listings.core.render.positions import PositionLimits
from etsy_listings.core.workspace.workspace import Workspace

if TYPE_CHECKING:
    from etsy_listings.server.api.simulator import SimulatorMode


def workspace(request: Request) -> Workspace:
    value: Workspace = request.app.state.workspace
    return value


def staging_store(request: Request) -> StagingStore:
    value: StagingStore = request.app.state.staging_store
    return value


def batch_store(request: Request) -> BatchStore:
    value: BatchStore = request.app.state.batch_store
    return value


def clients(request: Request) -> ClientFactories:
    value: ClientFactories = request.app.state.clients
    return value


def job_gate(request: Request) -> JobGate:
    value: JobGate = request.app.state.job_gate
    return value


def scheduler(request: Request) -> Scheduler:
    value: Scheduler = request.app.state.scheduler
    return value


def simulator(request: Request) -> SimulatorMode | None:
    """Set only on a server ``etsy-listings simulator`` started."""
    value: SimulatorMode | None = request.app.state.simulator
    return value


def push_devices(request: Request) -> DeviceStore:
    value: DeviceStore = request.app.state.push_devices
    return value


def push_sender(request: Request) -> PushSender:
    value: PushSender = request.app.state.push_sender
    return value


def extension_dir(request: Request) -> Path:
    value: Path = request.app.state.extension_dir
    return value


def backups(request: Request) -> BackupCoordinator:
    value: BackupCoordinator = request.app.state.backups
    return value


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
    preparations: Preparations = request.app.state.preparations
    return AfterResponse(preparations, background)
