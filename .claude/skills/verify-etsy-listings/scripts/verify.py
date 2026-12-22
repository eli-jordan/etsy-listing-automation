"""Launch, check, drive and clean up a verification run of the etsy-listings app.

    verify.py launch [--run NAME] [--extension]
    verify.py doctor
    verify.py browser goto|click|fill|press|wait|upload|text|snapshot|screenshot ...
    verify.py journey FILE
    verify.py cli NAME [--stdin FILE] -- ARGS...
    verify.py cleanup
    verify.py archive-uploads

Run it as ``env -u ETSY_LISTINGS_ROOT uv run python .claude/skills/verify-etsy-listings/
scripts/verify.py ...`` from the repo root. Every command but ``launch`` acts on ``--run``,
else ``$VERIFY_RUN``, else the newest running run. The skill's SKILL.md is the manual.
"""

from __future__ import annotations

import argparse
import sys

import commands
from runs import RefusedError


def parser() -> argparse.ArgumentParser:
    top = argparse.ArgumentParser(description="Verify the etsy-listings app in a throwaway run.")
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--run", help="the run's name (default: $VERIFY_RUN, else the newest)")
    sub = top.add_subparsers(dest="command", required=True)

    launch = sub.add_parser(
        "launch", parents=[common], help="seed a throwaway workspace, start the app and Chromium"
    )
    launch.add_argument(
        "--extension", action="store_true", help="build and load the Listings extension"
    )
    launch.add_argument(
        "--fake",
        action="store_true",
        help="test doubles for every service instead of the real ones",
    )

    sub.add_parser("doctor", parents=[common], help="is this run's instance worth driving?")
    sub.add_parser(
        "archive-uploads",
        parents=[common],
        help="archive the Printify uploads a cleaned-up real run recorded",
    )
    sub.add_parser(
        "cleanup",
        parents=[common],
        help="stop what the run started and remove all but its evidence",
    )

    journey = sub.add_parser(
        "journey", parents=[common], help="run a journey file's run(j) against the run"
    )
    journey.add_argument("file")

    cli = sub.add_parser(
        "cli", parents=[common], help="run etsy-listings in the run's workspace, with a transcript"
    )
    cli.add_argument("name", help="transcript name, e.g. plan-all")
    cli.add_argument("--stdin", help="a file whose lines answer the command's prompts")
    cli.add_argument("--timeout", type=float, default=300)
    cli.add_argument("args", nargs=argparse.REMAINDER)

    commands.add_browser_parser(sub, common)
    return top


def main(argv: list[str]) -> int:
    # The cygwin pty's stdout is cp1252: echoed app output (Typer's box drawing) would not encode.
    sys.stdout.reconfigure(errors="replace")  # type: ignore[union-attr]  # -- a TextIOWrapper at runtime
    child: list[str] | None = None
    if argv[:1] == ["cli"] and "--" in argv:
        # Everything after `--` is etsy-listings' own; before it, verify.py's options (`--run`,
        # `--stdin`) wherever they sit.
        cut = argv.index("--")
        argv, child = argv[:cut], argv[cut + 1 :]
    args = parser().parse_args(argv)
    if child is not None:
        # The REMAINDER right after NAME took verify.py's own options with it: read them back.
        mine = argparse.ArgumentParser(add_help=False)
        mine.add_argument("--run")
        mine.add_argument("--stdin")
        mine.add_argument("--timeout", type=float)
        for key, value in vars(mine.parse_args(args.args)).items():
            if value is not None:
                setattr(args, key, value)
        args.args = child
    try:
        return commands.dispatch(args)
    except RefusedError as refused:
        sys.stderr.write(f"refused: {refused}\n")
        return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
