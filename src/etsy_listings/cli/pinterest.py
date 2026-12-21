"""``etsy-listings pinterest …``: what the pin-week agent calls (technical design, *The CLI*;
ADR-0079).

A thin HTTP client to the running server's ``/api/pinterest/…``, like ``etsy-listings design``,
so the server stays the only writer. It opens no workspace. Every command prints the server's
JSON, ``{ok, pin?, errors[], render_errors[]}`` (``{ok, listing, variants[], errors[]}`` for
``seo``), and exits 1 when ``ok`` is false.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Annotated, Any, Final

import httpx
import typer

from etsy_listings.cli import design
from etsy_listings.cli.design import DEFAULT_SERVER, SERVER_ENV_VAR

_TIMEOUT_SECONDS: Final = 120.0
_PIN_FIELDS: Final = (
    "pattern",
    "mockup",
    "colour",
    "image",
    "prompt",
    "title",
    "description",
    "variant",
    "board",
    "new_board",
)

app = typer.Typer(
    no_args_is_help=True,
    help="What the pin-week agent calls: add and replace pins and end its turns, through the "
    "running server.",
)
pin_app = typer.Typer(no_args_is_help=True, help="Add a pin to a slot, or replace one.")
week_app = typer.Typer(no_args_is_help=True, help="End a pin week's turn.")
turn_app = typer.Typer(no_args_is_help=True, help="Say a turn can't be finished.")
seo_app = typer.Typer(
    no_args_is_help=True, help="Read or replace a listing's Pinterest SEO variants."
)
app.add_typer(pin_app, name="pin")
app.add_typer(week_app, name="week")
app.add_typer(turn_app, name="turn")
app.add_typer(seo_app, name="seo")

Server = Annotated[
    str,
    typer.Option(
        "--server",
        envvar=SERVER_ENV_VAR,
        show_envvar=True,
        help="The running etsy-listings server.",
    ),
]
Week = Annotated[str, typer.Option("--week", help="The week id from the brief: its Monday.")]
Pattern = Annotated[
    str,
    typer.Option(
        "--pattern",
        help="mockup, artwork, video (a slideshow of the listing's mockups), or an AI scene: "
        "model or flatlay (with --image).",
    ),
]
Mockup = Annotated[
    str | None,
    typer.Option(
        "--mockup",
        help="For mockup: one of the listing's mockups in shortlist.json. For video: the one it "
        "opens on, its cover.",
    ),
]
Colour = Annotated[str | None, typer.Option("--colour", help="For artwork: #rrggbb.")]
Image = Annotated[
    str | None,
    typer.Option("--image", help="For model or flatlay: the 2:3 scene you made in Kittl."),
]
Prompt = Annotated[
    str | None,
    typer.Option(
        "--prompt",
        help="For model or flatlay: the Kittl prompt, as Setting/Person/Props/Mood lines.",
    ),
]
Title = Annotated[str, typer.Option("--title", help="Up to 100 characters.")]
Description = Annotated[str, typer.Option("--description", help="Up to 500 characters.")]
Variant = Annotated[
    str | None,
    typer.Option(
        "--variant",
        help="An unused SEO variant of the listing's, from shortlist.json or seo set; give its "
        "title and description word for word.",
    ),
]
Listing = Annotated[str, typer.Argument(help="The listing's name.", metavar="LISTING")]
Board = Annotated[str, typer.Option("--board", help="The board's name.")]
NewBoard = Annotated[
    bool, typer.Option("--new-board", help="The board isn't in boards.json: propose it.")
]


def connect(server: str) -> httpx.Client:
    """The test seam: tests pass a client on the app."""
    return httpx.Client(base_url=server, timeout=_TIMEOUT_SECONDS)


@pin_app.command("add")
def add(  # noqa: PLR0913 -- the pin's fields
    *,
    week: Week,
    slot: Annotated[int, typer.Option("--slot", help="The slot's number in mix.json.")],
    listing: Annotated[str, typer.Option("--listing", help="A listing on the shortlist.")],
    pattern: Pattern,
    title: Title,
    description: Description,
    board: Board,
    mockup: Mockup = None,
    colour: Colour = None,
    image: Image = None,
    prompt: Prompt = None,
    variant: Variant = None,
    new_board: NewBoard = False,
    server: Server = DEFAULT_SERVER,
) -> None:
    """Add a pin to an empty slot; the app checks it and queues its image."""
    fields = _with_scene(server, week, _fields(locals()))
    _call(server, f"/api/pinterest/weeks/{week}/pins", {"slot": slot, "listing": listing, **fields})


@pin_app.command("replace")
def replace(  # noqa: PLR0913 -- the pin's fields
    pin: Annotated[str, typer.Argument(help="The pin's id, <week>-<n>.", metavar="PIN")],
    *,
    pattern: Pattern,
    mockup: Mockup = None,
    colour: Colour = None,
    image: Image = None,
    prompt: Prompt = None,
    title: Title,
    description: Description,
    variant: Variant = None,
    board: Board,
    new_board: NewBoard = False,
    server: Server = DEFAULT_SERVER,
) -> None:
    """Replace a pin's image and wording; it keeps its slot and goes back to review."""
    fields = _with_scene(server, pin.rsplit("-", 1)[0], _fields(locals()))
    _call(server, f"/api/pinterest/pins/{pin}/replace", fields)


@week_app.command("ready")
def ready(*, week: Week, server: Server = DEFAULT_SERVER) -> None:
    """End the build: the week goes to the seller for review."""
    _call(server, f"/api/pinterest/weeks/{week}/ready", None)


@week_app.command("uploaded")
def uploaded(
    *,
    week: Week,
    pins: Annotated[
        str, typer.Option("--pins", help="The pins you uploaded, comma-separated: <week>-<n>,…")
    ],
    server: Server = DEFAULT_SERVER,
) -> None:
    """End a post turn: these pins went up in the CSV; the app checks them in 3 hours."""
    ids = [pin.strip() for pin in pins.split(",") if pin.strip()]
    _call(server, f"/api/pinterest/weeks/{week}/uploaded", {"pins": ids})


@week_app.command("verified")
def verified(
    *,
    week: Week,
    file: Annotated[
        Path,
        typer.Option(
            "--file", exists=True, dir_okay=False, help="What you found, as the skill shows."
        ),
    ],
    server: Server = DEFAULT_SERVER,
) -> None:
    """End a verify turn with each uploaded pin's status and the boards you saw."""
    _call(server, f"/api/pinterest/weeks/{week}/verified", _json_file(file))


@week_app.command("readback")
def readback(
    *,
    week: Week,
    file: Annotated[
        Path,
        typer.Option(
            "--file", exists=True, dir_okay=False, help="What you found, as the skill shows."
        ),
    ],
    server: Server = DEFAULT_SERVER,
) -> None:
    """End a readback turn with the pins, stats and boards you found on Pinterest."""
    _call(server, f"/api/pinterest/weeks/{week}/readback", _json_file(file))


@turn_app.command("failed")
def failed(
    *,
    week: Week,
    reason: Annotated[str, typer.Option("--reason", help="Why, for the seller's push.")],
    pin: Annotated[
        str | None, typer.Option("--pin", help="A remake turn: the pin you couldn't remake.")
    ] = None,
    server: Server = DEFAULT_SERVER,
) -> None:
    """Say this turn can't be finished, and why."""
    _call(server, f"/api/pinterest/weeks/{week}/turn-failed", {"reason": reason, "pin": pin})


@seo_app.command("show")
def seo_show(listing: Listing, *, server: Server = DEFAULT_SERVER) -> None:
    """Print the listing's variants; a used one has its ``used_at``."""
    _call(server, f"/api/pinterest/seo/{listing}", None, method="GET")


@seo_app.command("set")
def seo_set(
    listing: Listing,
    *,
    file: Annotated[
        Path,
        typer.Option(
            "--file",
            exists=True,
            dir_okay=False,
            help='3 to 5 variants: {"variants": [{"title", "description", "keywords"}]}.',
        ),
    ],
    server: Server = DEFAULT_SERVER,
) -> None:
    """Replace the listing's variants; the app checks every title and description."""
    _call(server, f"/api/pinterest/seo/{listing}", _json_file(file), method="PUT")


def _fields(values: dict[str, Any]) -> dict[str, Any]:
    """The pin's fields from a command's arguments, by name."""
    return {name: values[name] for name in _PIN_FIELDS}


def _with_scene(server: str, week: str, fields: dict[str, Any]) -> dict[str, Any]:
    """The fields with ``--image`` sent to the app first: the pin names the scene it kept."""
    if fields["image"] is None:
        return fields
    path = f"/api/pinterest/weeks/{week}/scenes"
    stored = design.answer(
        connect(server), server, "POST", path, files=design.image_part(fields["image"])
    )
    if not stored.get("ok"):
        typer.echo(json.dumps(stored, indent=2))
        raise typer.Exit(code=1)
    return {**fields, "image": stored["scene"]}


def _json_file(file: Path) -> Any:
    try:
        return json.loads(file.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise typer.BadParameter(f"{file} isn't JSON: {exc}", param_hint="--file") from exc


def _call(server: str, path: str, body: Any, *, method: str = "POST") -> None:
    answer = design.answer(connect(server), server, method, path, json=body)
    typer.echo(json.dumps(answer, indent=2))
    if not answer.get("ok"):
        raise typer.Exit(code=1)
