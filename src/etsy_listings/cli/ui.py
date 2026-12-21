from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated

import typer

from etsy_listings.cli.options import RootOption, open_workspace
from etsy_listings.core.application.simulator.workspace_copy import (
    default_copy,
    prepare,
    read_record,
)
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.workspace.userpath import to_native_path
from etsy_listings.core.workspace.workspace import Workspace

LIVE_PORT = 8000


def ui(
    root: RootOption = None,
    host: str = typer.Option(
        "0.0.0.0",
        "--host",
        help="Network interface to listen on. The default lets other machines on your "
        "network reach it; pass 127.0.0.1 for this machine only.",
    ),
    port: int = typer.Option(8000, "--port", help="Port to listen on."),
) -> None:
    """Serve the web UI in the foreground; open the URL it prints in a browser.

    It holds the dashboard, listings and their editor, batches, listing
    templates, the calibrator, runs and settings. Ctrl-C stops it once any
    running apply finishes its current step.
    """
    from etsy_listings.server.hosting import (  # noqa: PLC0415 -- only `ui` pays the server's import cost (ADR-0052)
        serve,
    )

    try:
        serve(open_workspace(root), host=host, port=port)
    except UserFacingError as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(code=1) from exc


def simulator(  # noqa: PLR0913 -- each argument is one of the command's options
    root: RootOption = None,
    workspace: str | None = typer.Option(
        None,
        "--workspace",
        help="The simulator's own workspace. Default: beside the live one, named <name>-sim.",
        metavar="PATH",
    ),
    port: int = typer.Option(8100, "--port", help="Port to listen on; never 8000."),
    host: str = typer.Option(
        "127.0.0.1",
        "--host",
        help="Address to listen on: 0.0.0.0 lets a phone on the network open it.",
    ),
    *,
    static: Annotated[
        bool,
        typer.Option("--static", help="Serve the built UI without hot reload."),
    ] = False,
    reset: Annotated[
        bool,
        typer.Option(
            "--reset", help="Delete the simulator's workspace and copy the live one again."
        ),
    ] = False,
    push: Annotated[
        bool,
        typer.Option(
            "--push",
            help="Send real push notifications to the devices in the simulator's workspace. "
            "Off by default, so a copy of the live workspace never reaches the seller's phone.",
        ),
    ] = False,
    pin_agent: Annotated[
        bool,
        typer.Option(
            "--pin-agent",
            help="Build pin weeks with the real T3 agent (it makes real AI scenes, using Kittl "
            "credits) instead of recording its turns and seeding a sample week.",
        ),
    ] = False,
) -> None:
    """Serve a buyer simulator: fake Etsy and Printify for testing orders and follow-ups by hand.

    The first run copies the workspace (--root) into the simulator's own, caches included,
    leaving out orders, follow-ups, buyer conversations, the server's state, the Etsy sign-in
    and backups; later runs reuse that copy.
    Purchases, Etsy and Printify are faked and kept there; design runs are real. Open the
    printed URL in the Chrome with the Listings extension installed, and buy as a fake buyer.
    """
    from etsy_listings.server.hosting import (  # noqa: PLC0415 -- only the servers pay the server's import cost (ADR-0052)
        serve_simulator,
    )

    if port == LIVE_PORT:
        typer.echo("Port 8000 is the live app's; choose another --port.", err=True)
        raise typer.Exit(code=1)
    live = open_workspace(root)
    if read_record(live.root) is not None:
        typer.echo(f"{live.root} is a simulator workspace; --root names the live one.", err=True)
        raise typer.Exit(code=1)
    target = to_native_path(workspace) if workspace else default_copy(live.root)
    if reset or not target.exists():
        typer.echo(f"Copying {live.root} to {target} (this can take a few minutes)...")
    try:
        prepared = prepare(live.root, target, reset=reset, now=datetime.now(UTC))
    except UserFacingError as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(code=1) from exc
    copied = prepared.record.copied_at.astimezone().strftime("%Y-%m-%d %H:%M")
    typer.echo(f"Simulator workspace: {prepared.root} (copied {copied})")
    typer.echo(f"Fake Etsy inbox:     http://localhost:{port}/messages")
    typer.echo(f"Test app:            http://localhost:{port}/orders")
    try:
        serve_simulator(
            Workspace.discover(root_override=prepared.root),
            port=port,
            host=host,
            push=push,
            static=static,
            pin_agent=pin_agent,
        )
    except UserFacingError as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(code=1) from exc
