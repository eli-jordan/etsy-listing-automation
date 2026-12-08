"""``etsy-listings design …``: what the design agent calls (technical design, *What the
agent can call*; ADR-0065, P7).

A thin HTTP client to the running server's ``/api/design-runs/{run}/…``, so the server
stays the only writer: its locks are per process. It opens no workspace. There is no
command that changes status, sends a message or touches Printify.
"""

from __future__ import annotations

import json
from typing import Annotated, Any, Final, NoReturn

import httpx
import typer

from etsy_listings.core.workspace.userpath import to_native_path

SERVER_ENV_VAR: Final = "ETSY_LISTINGS_SERVER"
DEFAULT_SERVER: Final = "http://localhost:8000"
"""Where ``etsy-listings ui`` listens by default, and the service runs."""
_TIMEOUT_SECONDS: Final = 120.0

app = typer.Typer(
    no_args_is_help=True,
    help="What the design agent calls: read a design run, add to its order and end its turn, "
    "or record a buyer reply's reading, through the running server.",
)

Server = Annotated[
    str,
    typer.Option(
        "--server",
        envvar=SERVER_ENV_VAR,
        show_envvar=True,
        help="The running etsy-listings server.",
    ),
]
Run = Annotated[
    str,
    typer.Argument(
        help="The run id from the brief: <receipt>-<n>, or samples-<listing>-<n>.", metavar="RUN"
    ),
]
ImageFile = Annotated[str, typer.Argument(help="A PNG file.", metavar="IMAGE")]


def connect(server: str) -> httpx.Client:
    """The test seam: tests pass a client on the app or a recording transport."""
    return httpx.Client(base_url=server, timeout=_TIMEOUT_SECONDS)


@app.command()
def context(run: Run, server: Server = DEFAULT_SERVER) -> None:
    """Print the run's order, answers, notes, brief, allowed models, budget and the paths
    to read, as JSON."""
    _call(server, "GET", run, "context")


@app.command()
def check(run: Run, image: ImageFile, server: Server = DEFAULT_SERVER) -> None:
    """Run the app's checks on a design: key colour left, clear of the edge, 2K."""
    _call(server, "POST", run, "check", files=_image(image))


@app.command("add-version")
def add_version(  # noqa: PLR0913 -- the version's fields
    run: Run,
    image: ImageFile,
    *,
    model: Annotated[str, typer.Option("--model", help="The model that made it.")],
    verdict: Annotated[str, typer.Option("--verdict", help="What you checked and found.")],
    warning: Annotated[
        str | None, typer.Option("--warning", help="A check it still fails.")
    ] = None,
    sample: Annotated[
        str | None,
        typer.Option("--sample", help="A samples run: the sample this proof is for."),
    ] = None,
    server: Server = DEFAULT_SERVER,
) -> None:
    """Save a design as the order's next version, or a samples run's proof for --sample. The
    app re-runs its checks, and refuses a model the listing doesn't allow or a run past its
    version cap."""
    fields = {"model": model, "verdict": verdict}
    fields |= {"warning": warning} if warning else {}
    fields |= {"sample": sample} if sample else {}
    _call(server, "POST", run, "versions", files=_image(image), data=fields)


@app.command()
def log(
    run: Run,
    text: Annotated[
        str, typer.Argument(help="One line for the run's timeline step.", metavar="TEXT")
    ],
    server: Server = DEFAULT_SERVER,
) -> None:
    """Add a line to the run's timeline step."""
    _call(server, "POST", run, "log", json={"text": text})


@app.command("print-file")
def print_file(run: Run, image: ImageFile, server: Server = DEFAULT_SERVER) -> None:
    """Supply a hand-made print file, a transparent PNG, instead of the app's."""
    _call(server, "POST", run, "print-file", files=_image(image))


@app.command("photo-crop")
def photo_crop(
    run: Run,
    image: Annotated[
        str | None, typer.Argument(help="The crop to the subject.", metavar="[IMAGE]")
    ] = None,
    *,
    problem: Annotated[
        str | None,
        typer.Option("--problem", help="Why the photo won't do: the photo request quotes it."),
    ] = None,
    server: Server = DEFAULT_SERVER,
) -> None:
    """Save the photo check's crop, or the problem with the photo, or both. A photo check's end
    applies them; in a seller session on an order that needs a photo, a crop accepts the photo
    and starts the design at once."""
    files = _image(image) if image else None
    data = {"problem": problem} if problem else None
    _call(server, "POST", run, "photo-crop", files=files, data=data)


@app.command()
def finish(  # noqa: PLR0913 -- what the turn's end carries
    run: Run,
    *,
    summary: Annotated[
        str | None, typer.Option("--summary", help="One or two sentences for the timeline.")
    ] = None,
    spend: Annotated[
        float | None,
        typer.Option("--spend", help="US dollars spent; the run's ledger when left out."),
    ] = None,
    photo_problem: Annotated[
        str | None,
        typer.Option("--photo-problem", help="photo-check: the sentence the request quotes."),
    ] = None,
    asking: Annotated[
        str | None,
        typer.Option("--asking", help="Stop to ask the seller this, instead of finishing."),
    ] = None,
    server: Server = DEFAULT_SERVER,
) -> None:
    """End the app's turn on this run: the app records its end and moves the order on. With
    --asking, the run waits for the seller's answer in this thread, which continues it."""
    said = {
        "summary": summary,
        "spend": spend,
        "photo_problem": photo_problem,
        "asking": asking,
    }
    _call(server, "POST", run, "finish", json={k: v for k, v in said.items() if v is not None})


@app.command()
def generate(
    run: Run,
    *,
    notes: Annotated[
        str, typer.Option("--notes", help="What the seller asked for: the run's brief carries it.")
    ] = "",
    server: Server = DEFAULT_SERVER,
) -> None:
    """From a seller session, queue a generate run as the order page's Generate anyway does:
    for one, when the seller overrides a failed photo check. It starts as the order's next
    turn in this thread."""
    _call(server, "POST", run, "generate", json={"notes": notes})


@app.command()
def edit(
    run: Run,
    *,
    notes: Annotated[
        str, typer.Option("--notes", help="The change, as the edit run's brief carries it.")
    ] = "",
    server: Server = DEFAULT_SERVER,
) -> None:
    """From a seller session, queue an edit run on the current version. With no notes on an
    extra revision request, it is Make it anyway, on the buyer's change notes."""
    _call(server, "POST", run, "edit", json={"notes": notes})


@app.command()
def pick(
    run: Run,
    version: Annotated[str, typer.Argument(help="The version, such as v2.")],
    server: Server = DEFAULT_SERVER,
) -> None:
    """From a seller session, pick the version the order shows and the next proof sends."""
    _call(server, "POST", run, "pick", json={"version": version})


@app.command()
def reclassify(
    run: Run,
    message: Annotated[
        str, typer.Argument(help="The buyer message's id, from design context's buyer_messages.")
    ],
    classification: Annotated[str, typer.Argument(help="approval, changes, question or note.")],
    server: Server = DEFAULT_SERVER,
) -> None:
    """From a seller session, correct how a buyer message was read, as the order page's
    Not right? does; the order moves as if it had been read so."""
    _call(
        server,
        "POST",
        run,
        "reclassify",
        json={"message": message, "classification": classification},
    )


@app.command()
def session(
    owner: Annotated[
        str,
        typer.Argument(
            help="The order's receipt, or the custom listing's name.", metavar="RECEIPT|LISTING"
        ),
    ],
    server: Server = DEFAULT_SERVER,
) -> None:
    """Open a seller session for changes the seller asks for in this thread (or answer the
    open one), and print its run id."""
    _request(server, "POST", "/api/design-runs/sessions", json={"owner": owner})


Receipt = Annotated[int, typer.Argument(help="The order's receipt.", metavar="RECEIPT")]
Note = Annotated[
    str,
    typer.Option(
        "--note", help="Why, in a few words; for a custom order's changes, what to change."
    ),
]


@app.command()
def reading(
    receipt: Receipt,
    message: Annotated[
        str, typer.Argument(help="The reply's message id, from the brief.", metavar="MESSAGE")
    ],
    value: Annotated[
        str,
        typer.Argument(
            help="A buyer reply before shipping: approval, changes, question or note; after: "
            "happy, unhappy, question or unclear. A seller message: a kind the brief names, or "
            "own_words.",
            metavar="VALUE",
        ),
    ],
    *,
    note: Note = "",
    server: Server = DEFAULT_SERVER,
) -> None:
    """Record how a buyer's reply reads, or what a message the seller sent was, in the words the
    brief gives: the app moves the order as the reading says (ADR-0070)."""
    _record_reading(server, receipt, message, value, note)


@app.command("reply-reading", deprecated=True)
def reply_reading(
    receipt: Receipt,
    *,
    message: Annotated[str, typer.Option("--message", help="The reply's message id.")],
    reading: Annotated[str, typer.Option("--reading", help="happy, unhappy, question or unclear.")],
    note: Note = "",
    server: Server = DEFAULT_SERVER,
) -> None:
    """Deprecated: use design reading. Its old name, kept for one release (ADR-0070)."""
    _record_reading(server, receipt, message, reading, note)


def _record_reading(server: str, receipt: int, message: str, value: str, note: str) -> None:
    body = {"value": value, "note": note}
    _request(server, "POST", f"/api/orders/{receipt}/messages/{message}/reading", json=body)


def _image(path: str) -> dict[str, tuple[str, bytes, str]]:
    native = to_native_path(path)
    try:
        data = native.read_bytes()
    except OSError as exc:
        _fail(f"can't read {path}: {exc.strerror or exc}")
    return {"image": (native.name, data, "image/png")}


def _call(server: str, method: str, run: str, endpoint: str, **request: Any) -> None:
    _request(server, method, f"/api/design-runs/{run}/{endpoint}", **request)


def _request(server: str, method: str, path: str, **request: Any) -> None:
    """Print the answer as JSON, or the server's reason on stderr with exit 1."""
    client = connect(server)
    try:
        response = client.request(method, path, **request)
    except httpx.TransportError as exc:
        _fail(
            f"can't reach the etsy-listings server at {server} ({exc}): start it with "
            f"`etsy-listings ui`, or pass --server"
        )
    finally:
        client.close()
    if response.is_error:
        _fail(_detail(response))
    typer.echo(json.dumps(response.json(), indent=2) if response.content else "")


def _detail(response: httpx.Response) -> str:
    try:
        detail = response.json().get("detail")
    except (ValueError, AttributeError):
        detail = None
    return detail if isinstance(detail, str) else f"{response.status_code}: {response.text}"


def _fail(message: str) -> NoReturn:
    typer.echo(message, err=True)
    raise typer.Exit(code=1)
