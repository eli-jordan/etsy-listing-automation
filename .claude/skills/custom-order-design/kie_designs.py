"""Designs through Kie.ai for a design run, counted in the run's ledger.

    kie_designs.py generate RUN MODEL OUTPUT --look LOOK_FILE [--text TEXT] \
        --image CROP [--image REFERENCE]
    kie_designs.py edit RUN MODEL CURRENT OUTPUT --change CHANGE_FILE
    kie_designs.py order RUN [--kittl-monthly-remaining N --kittl-monthly-expires ISO]
    kie_designs.py reserve RUN MODEL --provider kittl
    kie_designs.py refund RUN ENTRY
    kie_designs.py spend RUN
    kie_designs.py keyed MODEL CURRENT OUTPUT
    kie_designs.py crop PHOTO OUTPUT --box LEFT TOP RIGHT BOTTOM   (shares, 0 to 1)

`kie_designs.py` is `uv run python .claude/skills/custom-order-design/kie_designs.py`,
run from the repo root. RUN is the run folder `design context` prints as `paths.run`.
It holds the app's budget.json; every generation is reserved in ledger.jsonl beside it
first, and refused when it would pass max_generations or max_spend or use a model the
listing doesn't allow (ADR-0065: the limits live in the tools, not the prompt). A job
that fails costs nothing, so its reservation is given back; one that may still finish
on Kie (a timeout) stays counted, once: the rerun that collects it keeps that reservation.

`generate` writes the prompt from the skill's design-prompt.md with the listing's
look (its brief, filled with the buyer's answers) and the buyer's text, and sends the
crop and the style reference, in that order. `edit` sends the current version with a
change. The app keeps versions cut out, and no generator takes transparency, so `edit` puts
the version back on the key colour in the run folder first; `keyed` does only that, for an
edit through Kittl. Both save the design on its magenta key colour to OUTPUT, with the prompt beside
it as OUTPUT.prompt.md. `reserve` and `refund` count a Kittl generation against the same
budget. `spend` prints the run's totals as JSON, for the output's `spend`.

`order` prints the providers to try, in order, as JSON: the budget's `providers`, with Kittl
moved after Kie when Kittl's monthly credits left, shared over the days until they renew, fall
below the budget's `kittl_reserve_per_day` (credits the seller keeps for using Kittl by hand).
Without Kittl's balance, Kie goes first. It also records what it saw in providers.json in RUN:
Kittl's balance as passed, Kie's credits read with the run's Kie key, the order and the
reason, for the app's Admin page.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import sys
import time
import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from PIL import Image

from etsy_listings.core.imaging.cutout import on_key

sys.path.insert(0, str(Path(__file__).parents[1] / "create-mockup-template-cc1717"))
import kie

HERE = Path(__file__).parent
PROMPT_TEMPLATE = HERE / "design-prompt.md"
BUDGET_FILE = "budget.json"
LEDGER_FILE = "ledger.jsonl"
PROVIDERS_FILE = "providers.json"
LOCK_FILE = "ledger.lock"
LOCK_WAIT_SECONDS = 30
LOCK_STALE_SECONDS = 120
LOCK_POLL_SECONDS = 0.1
BASE_URL_ENV = "KIE_BASE_URL"
"""Another host serving Kie's API, such as a test's fake Kie server; unset, Kie.ai."""
KEY_HEX = "#FF00FF"  # magenta: a green key cuts holes in green eyes (design.md, Generation)
CENTS = 4
DEFAULT_PROVIDERS = ("kittl", "kie")
"""The app's default, for a budget.json written before it carried ``providers``."""
DEFAULT_KITTL_RESERVE = 10
"""Kittl credits a day the seller keeps, for a budget.json written before it carried one."""
BLANK_RUN = re.compile(r"\n{3,}")
"""What an empty paragraph leaves behind in the prompt."""
REFERENCE = (
    "The second attached image is the style reference. Take only its style: none of its "
    "subject, composition or lettering."
)
WITH_TEXT = 'Letter exactly this text, spelled as written, and no other words: "{text}".'
NO_TEXT = (
    "No text anywhere in the design: no letters, numbers, names, signatures or words from "
    "the style reference."
)
EDIT_PROMPT = """Edit the attached t-shirt design. Change only this:

{change}

Keep everything else exactly as it is: the composition, style, colours, line weights and \
every word. The background stays a perfectly flat solid {hex} filling the whole canvas, and \
{hex} appears nowhere in the artwork. Flat screen-print colour with crisp edges: no glows, \
soft shadows, sheen or semi-transparent areas."""


@dataclass(frozen=True)
class KieModel:
    task: kie.Model
    aspect_ratio: str
    """The closest to the print area that the model takes at 2K: GPT Image 2 refuses 4:5."""
    size: tuple[int, int]
    """What it answers at that ratio."""
    cost: float
    """US dollars per 2K image: 6 and 10 Kie credits, as spike 7 paid. Only a fallback: the
    app prices each allowed model in the run's ``budget.json`` (``model_costs``)."""


GPT_IMAGE_2 = kie.Model("gpt-image-2-image-to-image", "input_urls", output_format=None)
MODELS = {
    "nano-banana-2.1": KieModel(kie.NANO_BANANA, "4:5", (1856, 2304), 0.03),
    "gpt-image-2": KieModel(GPT_IMAGE_2, "3:4", (1536, 2048), 0.05),
}
"""The listing's model ids (``custom.proofs``) and what Kie calls them."""


class BudgetError(Exception):
    """A generation the run's budget doesn't allow."""


@dataclass(frozen=True)
class Totals:
    generations: int
    spend: float


# ---------------------------------------------------------------- prompts


def generate_prompt(look: str, text: str | None, *, reference: bool = True) -> str:
    """The skill's prompt for the look and the buyer's text, naming the style reference as the
    second image when one is sent."""
    template = PROMPT_TEMPLATE.read_text(encoding="utf-8").strip()
    lettering = WITH_TEXT.format(text=text.strip()) if text and text.strip() else NO_TEXT
    filled = {
        "__REFERENCE__": REFERENCE if reference else "",
        "__LOOK__": look.strip(),
        "__TEXT__": lettering,
    }
    for marker, value in filled.items():
        template = template.replace(marker, value)
    return BLANK_RUN.sub("\n\n", template)


def edit_prompt(change: str, hex_code: str) -> str:
    return EDIT_PROMPT.format(change=change.strip(), hex=hex_code)


# ---------------------------------------------------------------- ledger


class Ledger:
    """The run's generations and spend, against the budget the app wrote."""

    def __init__(self, run: Path) -> None:
        self.run = run
        self.path = run / LEDGER_FILE

    def budget(self) -> dict[str, Any]:
        loaded = json.loads((self.run / BUDGET_FILE).read_text(encoding="utf-8"))
        return loaded if isinstance(loaded, dict) else {}

    def cost(self, model: str) -> float:
        """What one generation costs: the app's price in the budget, else this helper's."""
        priced = self.budget().get("model_costs")
        if isinstance(priced, dict) and isinstance(priced.get(model), int | float):
            return float(priced[model])
        return model_spec(model).cost

    def totals(self) -> Totals:
        entries = self._entries()
        failed = {e["id"] for e in entries if e.get("state") == "failed"}
        kept = [e for e in entries if e.get("state") == "reserved" and e["id"] not in failed]
        spend = round(sum(float(e.get("cost", 0)) for e in kept), CENTS)
        return Totals(generations=len(kept), spend=spend)

    def reserve(self, model: str, *, provider: str = "kie") -> str:
        """Count one generation before it starts, or refuse it with the reason."""
        cost = self.cost(model)
        with self._lock():
            self._refusal(model, cost)
            entry = uuid.uuid4().hex[:12]
            self._append(
                {
                    "id": entry,
                    "state": "reserved",
                    "model": model,
                    "provider": provider,
                    "cost": cost,
                },
            )
        return entry

    def refund(self, entry: str) -> None:
        with self._lock():
            self._append({"id": entry, "state": "failed"})

    def _refusal(self, model: str, cost: float) -> None:
        budget = self.budget()
        allowed = [m for m in budget.get("allowed_models", []) if isinstance(m, str)]
        if model not in allowed:
            raise BudgetError(
                f"{model} isn't a model this listing allows; it allows {', '.join(allowed)}"
            )
        used = self.totals()
        cap = int(budget.get("max_generations", 0))
        if used.generations >= cap:
            raise BudgetError(
                f"the run's budget allows {cap} generations and it has used {used.generations}"
            )
        limit = float(budget.get("max_spend", 0))
        if round(used.spend + cost, CENTS) > limit:
            raise BudgetError(
                f"${cost:.2f} more would pass the run's ${limit:.2f} spending cap "
                f"(${used.spend:.2f} spent)"
            )

    def _entries(self) -> list[dict[str, Any]]:
        if not self.path.is_file():
            return []
        lines = self.path.read_text(encoding="utf-8").splitlines()
        return [json.loads(line) for line in lines if line.strip()]

    def _append(self, entry: dict[str, Any]) -> None:
        line = json.dumps({"at": datetime.now(UTC).isoformat(timespec="seconds"), **entry})
        with self.path.open("ab") as ledger:
            ledger.write(f"{line}\n".encode())

    @contextmanager
    def _lock(self) -> Iterator[None]:
        """Two generations the agent starts at once must not both fit the last slot."""
        lock = self.run / LOCK_FILE
        deadline = time.monotonic() + LOCK_WAIT_SECONDS
        while True:
            try:
                os.close(os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
                break
            except FileExistsError:
                if _stale(lock):
                    lock.unlink(missing_ok=True)
                elif time.monotonic() > deadline:
                    raise BudgetError(f"{lock} is held; try again") from None
                time.sleep(LOCK_POLL_SECONDS)
        try:
            yield
        finally:
            lock.unlink(missing_ok=True)


def _stale(lock: Path) -> bool:
    try:
        return time.time() - lock.stat().st_mtime > LOCK_STALE_SECONDS
    except FileNotFoundError:
        return False


def model_spec(model: str) -> KieModel:
    try:
        return MODELS[model]
    except KeyError:
        raise BudgetError(f"no Kie model for {model}; known: {', '.join(MODELS)}") from None


# ---------------------------------------------------------------- provider order


def now() -> datetime:
    """The current time; tests replace it."""
    return datetime.now(UTC)


def provider_order(
    budget: dict[str, Any],
    *,
    kittl_remaining: float | None,
    kittl_expires: datetime | None,
    at: datetime,
) -> dict[str, Any]:
    """The providers to try, in order, with the reason. Kittl goes after Kie when its monthly
    credits left per day until they renew (a part day counts as a day) are below the reserve,
    or when its balance is unknown; the reserve applies only while Kittl comes before Kie."""
    listed = budget.get("providers")
    providers = (
        [p for p in listed if isinstance(p, str)]
        if isinstance(listed, list)
        else list(DEFAULT_PROVIDERS)
    )
    reserve = budget.get("kittl_reserve_per_day", DEFAULT_KITTL_RESERVE)
    reserve = reserve if isinstance(reserve, int | float) else DEFAULT_KITTL_RESERVE
    answer: dict[str, Any] = {"providers": providers, "reserve_per_day": reserve}
    if not _kittl_before_kie(providers):
        return {**answer, "reason": "Kittl doesn't come before Kie, so the reserve doesn't apply."}
    if reserve <= 0:
        return {**answer, "reason": "The Kittl reserve is 0, so the check is off."}
    if kittl_remaining is None or kittl_expires is None:
        reason = "Kittl's balance couldn't be read, so Kie goes first."
        return {**answer, "providers": _kie_first(providers), "reason": reason}
    if kittl_expires <= at:
        reason = (
            f"Kittl's monthly credits expired at {kittl_expires.isoformat()}, so the balance is "
            "out of date and Kie goes first."
        )
        return {**answer, "providers": _kie_first(providers), "reason": reason}
    return {**answer, **_by_credits_a_day(providers, reserve, kittl_remaining, kittl_expires - at)}


def _by_credits_a_day(
    providers: list[str], reserve: float, remaining: float, left: timedelta
) -> dict[str, Any]:
    days = max(1, math.ceil(left / timedelta(days=1)))
    per_day = remaining / days
    shown = f"Kittl has {remaining:g} monthly credits for {days} day{'s' if days != 1 else ''}"
    if per_day < reserve:
        return {
            "providers": _kie_first(providers),
            "kittl_per_day": round(per_day, 1),
            "reason": f"{shown}, {per_day:.1f} a day, under the {reserve:g} a day the seller "
            "keeps, so Kie goes first.",
        }
    return {
        "providers": providers,
        "kittl_per_day": round(per_day, 1),
        "reason": f"{shown}, {per_day:.1f} a day, at or above the {reserve:g} a day the seller "
        "keeps, so Kittl stays first.",
    }


def _kittl_before_kie(providers: list[str]) -> bool:
    return (
        "kittl" in providers
        and "kie" in providers
        and providers.index("kittl") < providers.index("kie")
    )


def _kie_first(providers: list[str]) -> list[str]:
    """Kittl moved to just after Kie, the rest kept in order."""
    without = [p for p in providers if p != "kittl"]
    kie = without.index("kie")
    return [*without[: kie + 1], "kittl", *without[kie + 1 :]]


def kie_credits() -> float | None:
    """Kie's credits left, read with the key generations use; ``None`` without a key or an
    answer, as the order doesn't depend on it."""
    try:
        return float(kie.balance(kie.api_key()))
    except (SystemExit, kie.KieError, OSError, ValueError):
        return None


def record_providers(
    run: Path, decided: dict[str, Any], balance: dict[str, Any], *, at: datetime
) -> None:
    """``providers.json``: the balances this run saw, which the app shows as the last seen.
    ``balance`` is :func:`provider_order`'s Kittl arguments."""
    remaining, expires = balance["kittl_remaining"], balance["kittl_expires"]
    kittl = (
        None
        if remaining is None
        else {"remaining": remaining, "expires": None if expires is None else expires.isoformat()}
    )
    kie_left = kie_credits()
    record = {
        "seen_at": at.isoformat(),
        "kittl": kittl,
        "kie": None if kie_left is None else {"credits": kie_left},
        "providers": decided["providers"],
        "reason": decided["reason"],
    }
    target = run / PROVIDERS_FILE
    temporary = target.with_suffix(".tmp")
    temporary.write_bytes((json.dumps(record, indent=2) + "\n").encode("utf-8"))
    temporary.replace(target)


def _instant(text: str) -> datetime:
    """An ISO time, as Kittl writes ``expiresAt`` (``2026-12-11T14:42:28.000Z``)."""
    parsed = datetime.fromisoformat(text)
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


# ---------------------------------------------------------------- generating


def generate(run: Path, model: str, prompt: str, images: list[Path], output: Path) -> str:
    """One design on the key colour, reserved in the ledger first. Returns its entry.

    A timeout leaves Kie's task to finish, and kie.py's ticket lets a rerun of the same
    model and prompt collect it: the rerun keeps the timed-out reservation instead of
    counting the one task twice."""
    spec = model_spec(model)
    ledger = Ledger(run)
    held = output.with_suffix(".entry")
    digest = hashlib.sha256(f"{model} {prompt}".encode()).hexdigest()
    entry = _held_entry(held, digest) or ledger.reserve(model)
    try:
        key = kie.api_key()
        urls = [kie.upload(image, key) for image in images]
        brief = output.with_name(f"{output.name}.prompt.md")
        brief.parent.mkdir(parents=True, exist_ok=True)
        brief.write_bytes(prompt.encode("utf-8"))
        kie.generate(
            urls,
            brief,
            output,
            key,
            spec.aspect_ratio,
            model=spec.task,
        )
    except kie.TransientError:
        held.write_bytes(f"{digest} {entry}".encode())
        raise
    except BaseException:
        held.unlink(missing_ok=True)
        ledger.refund(entry)
        raise
    held.unlink(missing_ok=True)
    return entry


def _held_entry(held: Path, digest: str) -> str | None:
    """The reservation a timed-out generation of this model and prompt kept."""
    if not held.is_file():
        return None
    saved, _, entry = held.read_bytes().decode().partition(" ")
    return (entry or None) if saved == digest else None


def crop(photo: Path, output: Path, box: tuple[float, float, float, float]) -> None:
    """``box`` is left, top, right and bottom as shares of the photo's width and height."""
    with Image.open(photo) as image:
        width, height = image.size
        left, top, right, bottom = box
        pixels = (
            round(left * width),
            round(top * height),
            round(right * width),
            round(bottom * height),
        )
        cut = image.convert("RGB").crop(pixels)
    output.parent.mkdir(parents=True, exist_ok=True)
    cut.save(output, "PNG")


# ---------------------------------------------------------------- command line


def parser() -> argparse.ArgumentParser:
    top = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    commands = top.add_subparsers(dest="command", required=True)
    make = commands.add_parser("generate")
    make.add_argument("run", type=Path)
    make.add_argument("model", choices=sorted(MODELS))
    make.add_argument("output", type=Path)
    make.add_argument("--look", type=Path, required=True, help="the filled-in brief")
    make.add_argument("--text", help="the buyer's text, exactly; omit for none")
    make.add_argument("--image", type=Path, action="append", required=True)
    change = commands.add_parser("edit")
    change.add_argument("run", type=Path)
    change.add_argument("model", choices=sorted(MODELS))
    change.add_argument("current", type=Path)
    change.add_argument("output", type=Path)
    change.add_argument("--change", type=Path, required=True, help="a file saying what to change")
    order = commands.add_parser("order")
    order.add_argument("run", type=Path)
    order.add_argument(
        "--kittl-monthly-remaining",
        type=float,
        help="balance.monthly.remaining from kittl-get-token-balance; omit when unread",
    )
    order.add_argument(
        "--kittl-monthly-expires",
        type=_instant,
        help="balance.monthly.expiresAt from kittl-get-token-balance; omit when unread",
    )
    hold = commands.add_parser("reserve")
    hold.add_argument("run", type=Path)
    hold.add_argument("model", choices=sorted(MODELS))
    hold.add_argument("--provider", default="kittl")
    give = commands.add_parser("refund")
    give.add_argument("run", type=Path)
    give.add_argument("entry")
    commands.add_parser("spend").add_argument("run", type=Path)
    keyed = commands.add_parser("keyed")
    keyed.add_argument("model", choices=sorted(MODELS))
    keyed.add_argument("current", type=Path)
    keyed.add_argument("output", type=Path)
    cut = commands.add_parser("crop")
    cut.add_argument("photo", type=Path)
    cut.add_argument("output", type=Path)
    cut.add_argument(
        "--box",
        type=float,
        nargs=4,
        required=True,
        metavar=("L", "T", "R", "B"),
        help="shares of the width and height, 0 to 1",
    )
    return top


def run_command(args: argparse.Namespace) -> None:
    def make() -> None:
        look = args.look.read_text(encoding="utf-8")
        prompt = generate_prompt(look, args.text, reference=len(args.image) > 1)
        say(generate(args.run, args.model, prompt, args.image, args.output))

    def change() -> None:
        prompt = edit_prompt(args.change.read_text(encoding="utf-8"), KEY_HEX)
        keyed = args.run / f"{args.current.stem}-keyed.png"
        on_key(args.current, keyed, model_spec(args.model).size)
        say(generate(args.run, args.model, prompt, [keyed], args.output))

    def order() -> None:
        at = now()
        balance = {
            "kittl_remaining": args.kittl_monthly_remaining,
            "kittl_expires": args.kittl_monthly_expires,
        }
        decided = provider_order(Ledger(args.run).budget(), **balance, at=at)
        record_providers(args.run, decided, balance, at=at)
        say(json.dumps(decided))

    commands: dict[str, Callable[[], None]] = {
        "generate": make,
        "edit": change,
        "order": order,
        "reserve": lambda: say(Ledger(args.run).reserve(args.model, provider=args.provider)),
        "refund": lambda: Ledger(args.run).refund(args.entry),
        "spend": lambda: say(json.dumps(Ledger(args.run).totals().__dict__)),
        "keyed": lambda: on_key(args.current, args.output, model_spec(args.model).size),
        "crop": lambda: crop(args.photo, args.output, tuple(args.box)),
    }
    commands[args.command]()


def say(message: str) -> None:
    sys.stdout.write(f"{message}\n")


def use_base_url() -> None:
    """Points the Kie calls at ``KIE_BASE_URL`` when it is set."""
    base = os.environ.get(BASE_URL_ENV, "").rstrip("/")
    if base:
        kie.API = f"{base}/api/v1"
        kie.UPLOAD = f"{base}/api/file-stream-upload"


def main(argv: list[str] | None = None) -> None:
    args = parser().parse_args(argv)
    use_base_url()
    try:
        run_command(args)
    except (BudgetError, kie.KieError, OSError, ValueError) as error:
        sys.exit(str(error))


if __name__ == "__main__":
    main()
