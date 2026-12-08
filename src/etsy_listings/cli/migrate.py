"""``etsy-listings migrate``: one-off rewrites of a workspace's records into a newer layout."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated

import typer

from etsy_listings.cli.options import RootOption, open_workspace
from etsy_listings.core.application import cache_records_migration, order_migration, records_move
from etsy_listings.core.application.conversation_migration import Summary, migrate

app = typer.Typer(
    no_args_is_help=True,
    help=(
        "Rewrite a workspace kept by an older version of the app. Stop the app first. When it "
        "asks for several, run conversations, then orders, then cache-records."
    ),
)


@app.command()
def conversations(
    root: RootOption = None,
    *,
    dry_run: Annotated[
        bool, typer.Option("--dry-run", help="Print what would change and write nothing.")
    ] = False,
) -> None:
    """Move each order's Etsy conversation into its own <receipt>.jsonl.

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
            typer.echo("Nothing to migrate: every conversation has its own file already.")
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


@app.command()
def orders(
    root: RootOption = None,
    *,
    dry_run: Annotated[
        bool, typer.Option("--dry-run", help="Print what would change and write nothing.")
    ] = False,
) -> None:
    """Move orders/ and conversations/ under .state/, then each follow-ups/<receipt>.json into
    its order, .state/orders/<receipt>/order.json.

    A regular order gets its folder; a custom order's order.json becomes the order's custom
    part with the follow-up beside it (ADR-0070). The folders are renamed, not copied: their
    renames are listed in .state/migrations/orders-<UTC time>/moves.json, and every file it
    rewrites is copied there first. Running it again changes nothing. Run
    `migrate conversations` first if the app asks for both. Stop the app (or its service)
    first: the app keeps no lock another process can see, and refuses to start until this has
    run.
    """
    workspace = open_workspace(root)
    try:
        summary = order_migration.migrate(workspace, dry_run=dry_run, now=datetime.now(UTC))
    except (order_migration.ConversationsFirstError, records_move.RecordsClashError) as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(code=1) from exc
    _report_orders(summary, dry_run=dry_run)
    if summary.kept:
        raise typer.Exit(code=1)


def _report_orders(summary: order_migration.Summary, *, dry_run: bool) -> None:
    for line in summary.kept:
        typer.echo(f"  kept, doesn't convert: {line}", err=True)
    if not summary.receipts and not summary.moved:
        if not summary.kept:
            typer.echo("Nothing to migrate: every follow-up is in its order already.")
        return
    typer.echo(f"{'Would migrate' if dry_run else 'Migrated'} {len(summary.receipts)} receipts.")
    lines = [
        *(
            (f"move {source} to {target}", f"moved {source} to {target}")
            for source, target in summary.moved
        ),
        *((f"rewrite {path}", f"rewrote {path}") for path in summary.changed),
        *((f"create {path}", f"created {path}") for path in summary.created),
        *((f"remove {path}", f"removed {path}") for path in summary.removed),
    ]
    for would, done in lines:
        typer.echo(f"  {'would ' + would if dry_run else done}")
    if summary.backup is not None:
        typer.echo(f"The files it changed are copied in {summary.backup}.")
    elif dry_run:
        typer.echo("Nothing was written (--dry-run).")


@app.command("cache-records")
def cache_records(
    root: RootOption = None,
    *,
    dry_run: Annotated[
        bool, typer.Option("--dry-run", help="Print what would move and write nothing.")
    ] = False,
) -> None:
    """Move the app's records out of .cache/ into .state/, where they are kept and backed up:
    the confirmed batches, .cache/batches/ to .state/batches/, and the AI proposals,
    .cache/proposals/ to .state/proposals/ (ADR-0071).

    The folders are renamed, not copied, and the renames are listed in
    .state/migrations/cache-records-<UTC time>/moves.json. A file already under .state/ with
    the same bytes is kept once; one that differs stops the run before anything moves. Running
    it again changes nothing, and finishes a run cut short. It doesn't depend on `migrate
    conversations` or `migrate orders`; when the app asks for all three, run it last. Stop the
    app (or its service) first: it refuses to start until this has run.
    """
    workspace = open_workspace(root)
    try:
        summary = cache_records_migration.migrate(workspace, dry_run=dry_run, now=datetime.now(UTC))
    except records_move.RecordsClashError as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(code=1) from exc
    if not summary.moved:
        typer.echo("Nothing to migrate: every record is under .state/ already.")
        return
    for source, target in summary.moved:
        typer.echo(f"  {'would move' if dry_run else 'moved'} {source} to {target}")
    if summary.backup is not None:
        typer.echo(f"The moves are listed in {summary.backup}.")
    elif dry_run:
        typer.echo("Nothing was written (--dry-run).")
