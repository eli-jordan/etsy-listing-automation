"""Canned deploy runs, served through ``page.route`` in the wire format the runs API
streams: a plan with an Etsy listing, drift and a price change, which the fixture
workspace (no shop configured) cannot plan for real."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from playwright.sync_api import Page, Route

from etsy_listings.core.application.deploy.run_overview import run_overview
from etsy_listings.core.application.deploy.run_view import RunView


def _stage(stage: str, *, changes=None, snapshot=None, drift=None, work=True, group=None):
    outcome = (
        {"type": "work", "reason": "changed", "changes": changes or [], "actions": []}
        if work
        else {"type": "idle"}
    )
    return {
        "outcome": outcome,
        "drift": drift or [],
        "group": group,
        "stage": stage,
        "snapshot": snapshot,
    }


def _plan(name: str) -> dict[str, Any]:
    sizes = ["S", "M", "L", "XL", "2XL", "3XL"]
    live = {
        "title": f"{name} T-Shirt, Hiking Shirt, Mountain Tee",
        "description": "A trail tee.\n\nWash cold.",
        "tags": ["hiking shirt", "mountain tee"],
        "materials": ["cotton"],
        "shop_section": None,
        "shipping_profile": None,
    }
    desired = {
        **live,
        "title": f"{name} Shirt, Comfort Colors Hiking Tee, Mountain Lover Gift",
        "tags": ["hiking shirt", "trail shirt"],
    }
    return {
        "listing": name,
        "is_live": True,
        "etsy_listing_id": 1698234512,
        "stage_plans": [
            _stage("render"),
            _stage(
                "printify_product",
                snapshot={
                    "live": [{"size": s, "colour": "black", "price": "349 NOK"} for s in sizes],
                    "desired": [{"size": s, "colour": "black", "price": "379 NOK"} for s in sizes],
                },
                changes=[
                    {
                        "kind": "price",
                        "size": s,
                        "before": "349 NOK",
                        "after": "379 NOK",
                        "color": "black",
                    }
                    for s in sizes
                ],
            ),
            _stage("publish", work=False),
            _stage(
                "etsy_listing",
                snapshot={"live": live, "desired": desired},
                changes=[
                    {
                        "kind": "field",
                        "path": "title",
                        "before": live["title"],
                        "after": desired["title"],
                    }
                ],
                drift=[
                    {
                        "path": "title",
                        "last_applied": live["title"],
                        "live": f"{name} Tee - Hiking Shirt for Mountain Lovers",
                    }
                ],
            ),
            _stage(
                "etsy_media", work=False, group="etsy_media", snapshot={"live": [], "desired": []}
            ),
        ],
    }


def _listing_view(
    *,
    plan: dict[str, Any] | None = None,
    fingerprint: str | None = None,
    failure: str | None = None,
) -> dict[str, Any]:
    """One listing in a served run view: planned as ``plan``, or failed with ``failure``."""
    return {
        "reviewed_plan": plan,
        "plan": plan,
        "fingerprint": fingerprint,
        "plan_failure": failure,
        "failure_message": failure,
        "stale": False,
        "checking_stage": None,
        "stage_runtime": {},
        "previews_rendered": [],
    }


RUNS = "**/api/runs**"


def route_run(
    page: Page, run_id: str, scope: str, names: list[str], failed: dict[str, str] | None = None
) -> None:
    """Serve :func:`run_answer`'s run from ``page``'s runs API."""
    page.route(RUNS, run_answer(run_id, scope, names, failed))


def run_answer(
    run_id: str, scope: str, names: list[str], failed: dict[str, str] | None = None
) -> Callable[[Route], None]:
    """Answers to the runs API for one finished plan run of ``names``, with the
    listings in ``failed`` failing to plan with that message."""
    listings: dict[str, dict[str, Any]] = {
        name: _listing_view(failure=message) for name, message in (failed or {}).items()
    }
    for name in names:
        planned = _plan(name)
        listings[name] = _listing_view(plan=planned, fingerprint=f"fp-{name}")
    fields = {
        "version": len(listings) + 3,
        "phase": "ready",
        "apply_started": False,
        "phase_times": {},
        "generated_at": "2026-11-24T10:00:01Z",
        "result_at": None,
        "reviewed_listing_order": names,
        "listings": listings,
        "current_listing": None,
        "current_stage": None,
    }
    folded = RunView.model_validate(fields)
    view = folded.model_copy(update={"overview": run_overview(folded)}).model_dump(mode="json")
    summary = {
        "id": run_id,
        "scope": scope,
        "batch_id": None,
        "listings": names + list(failed or {}),
        "seen": False,
        "reviewed_run_id": None,
        "created_at": "2026-11-24T10:00:00Z",
        "waiting_for_backup": False,
        "kind": "plan",
        "phase": "ready",
        "finished": True,
    }

    def handle(route: Route) -> None:
        url = route.request.url
        if url.endswith("/events"):
            route.fulfill(status=200, headers={"content-type": "text/event-stream"}, body="")
        elif url.endswith("/seen"):
            route.fulfill(status=204, body="")
        elif f"/api/runs/{run_id}" in url:
            route.fulfill(json={**summary, "view": view})
        elif "/api/runs?" in url:
            route.fulfill(json=[summary])
        else:
            route.continue_()

    return handle
