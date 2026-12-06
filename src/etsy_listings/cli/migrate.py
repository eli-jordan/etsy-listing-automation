"""``etsy-listings migrate``: one-off rewrites of a workspace's records into a newer layout."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated

import typer

from etsy_listings.cli.options import RootOption, open_workspace
from etsy_listings.core.application.conversation_migration import Summary, migrate

app = typer.Typer(
    no_args_is_help=True,
    help="Rewrite a workspace kept by an older version of the app. Stop the app first.",
)


@app.command()
def conversations(
    root: RootOption = None,
    *,
    dry_run: Annotated[
        bool, typer.Option("--dry-run", help="Print what would change and write nothing.")
    ] = False,
) -> None:
    """Move each order's Etsy conversation into conversations/<receipt>.jsonl.

    The buyer's messages, the seller's sends and how each reply read leave the custom
    orders' events.jsonl and the follow-ups/<receipt>.json files, which are rewritten without
    them. Every file it changes is copied to .state/migrations/conversations-<UTC time>/ first.
    Running it again changes nothing. Stop the app (or its service) first: the app keeps no
    lock another process can see, and refuses to start until this has run.
    """
    workspace = open_workspace(root)
    summary = migrate(workspace, dry_run=dry_run, now=datetime.now(UTC))
    _report(summary, dry_run=dry_run)
    if summary.kept:
        raise typer.Exit(code=1)


def _report(summary: Summary, *, dry_run: bool) -> None:
    for line in summary.kept:
        typer.echo(f"  kept, doesn't convert: {line}", err=True)
    if not summary.receipts:
        if not summary.kept:
            typer.echo("Nothing to migrate: every conversation is in conversations/ already.")
        return
    would = "Would migrate" if dry_run else "Migrated"
    typer.echo(
        f"{would} {len(summary.receipts)} receipts: {summary.entries} conversation entries, "
        f"{summary.moved} order log lines moved."
    )
    for path in summary.changed:
        typer.echo(f"  {'would rewrite' if dry_run else 'rewrote'} {path}")
    for path in summary.created:
        typer.echo(f"  {'would create' if dry_run else 'created'} {path}")
    if summary.backup is not None:
        typer.echo(f"The files it changed are copied in {summary.backup}.")
    elif dry_run:
        typer.echo("Nothing was written (--dry-run).")
