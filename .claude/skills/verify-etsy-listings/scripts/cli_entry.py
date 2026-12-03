"""``etsy-listings`` for ``verify.py cli``: in a real run, behind the same live sign-in and
guards as the run's server, and refusing what would leave drafts behind or reach the shop
unguarded.

    cli_entry.py STATE_JSON ARGS...
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import real
from runs import RunState

REFUSED_ARGS = {"--publish": "publishing a listing", "ui": "serving the app with real clients"}
REFUSED_COMMANDS = {
    "setup": "re-authorising the live accounts",
    "auth": "re-authorising the live accounts",
}
"""``auth --check`` only reads, so it stays allowed."""


def refusal(args: list[str]) -> str | None:
    """Why a real run refuses ``args``, or None."""
    command = args[0] if args else ""
    if command in REFUSED_COMMANDS and "--check" not in args:
        return REFUSED_COMMANDS[command]
    if command == "ui":
        return REFUSED_ARGS["ui"]
    return REFUSED_ARGS["--publish"] if "--publish" in args else None


def main() -> None:
    state = RunState(**json.loads(Path(sys.argv[1]).read_bytes()))
    args = sys.argv[2:]
    if state.mode == "real":
        refused = refusal(args)
        if refused:
            raise SystemExit(f"verify-etsy-listings refused: {refused} in a real run")
        real.guard_cli_process(state)
    from etsy_listings.cli.app import main as etsy_listings  # noqa: PLC0415 -- after the guards

    sys.argv = ["etsy-listings", *args]
    etsy_listings()


if __name__ == "__main__":
    main()
