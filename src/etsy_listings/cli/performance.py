from __future__ import annotations

import webbrowser
from typing import Annotated

import typer

from etsy_listings.cli.options import RootOption, open_workspace
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.performance_dashboard import (
    GRAFANA_VERSION,
    DashboardServer,
    GrafanaRelease,
)


def perf_dashboard(
    root: RootOption = None,
    port: int = typer.Option(3300, "--port", help="Port to listen on, on this machine only."),
    *,
    browser: Annotated[
        bool,
        typer.Option("--browser/--no-browser", help="Open the dashboard in the browser."),
    ] = True,
) -> None:
    """Show charts of how long the app's pages, requests and deploys take.

    Runs Grafana on the timings this workspace's server has recorded, until Ctrl-C. The first
    run downloads Grafana (about 600 MB) into ~/.etsy-listings/grafana, where it takes about
    850 MB. The charts keep up with a running server.
    """
    workspace = open_workspace(root)
    release = GrafanaRelease()
    server = DashboardServer(release, workspace.telemetry_file(), port)

    def ready(url: str) -> None:
        typer.echo(f"{url}\nCtrl-C stops it.")
        if browser:
            webbrowser.open(url)

    try:
        server.check()
        if not release.installed():
            typer.echo(f"Downloading Grafana {GRAFANA_VERSION} (about 600 MB, the first time)...")
            release.install()
        typer.echo("Starting the dashboard...")
        server.run(ready)
    except UserFacingError as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(code=1) from exc
    except KeyboardInterrupt:
        typer.echo("Stopped.")
