"""``verify.py browser ...``: one user action or observation on the run's page per command,
each logged with its result to ``evidence/steps.log``."""

from __future__ import annotations

import argparse
import sys
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from typing import Any

from playwright.sync_api import Page
from runs import RunState

import browser

ACTIONS = (
    "goto",
    "click",
    "fill",
    "select",
    "press",
    "wait",
    "upload",
    "text",
    "snapshot",
    "screenshot",
)


def add_parser(sub: Any, common: argparse.ArgumentParser) -> None:
    step = sub.add_parser(
        "browser", parents=[common], help="one action or observation on the run's page"
    )
    step.add_argument("action", choices=ACTIONS)
    step.add_argument("value", nargs="?", help="goto: a path; press: a key; snapshot: a name")
    step.add_argument("--role", help="ARIA role, e.g. button, dialog, region, radio")
    step.add_argument("--name", help="accessible name for --role")
    step.add_argument("--label", help="form label (get_by_label)")
    step.add_argument("--text", help="visible text (get_by_text)")
    step.add_argument("--exact", action="store_true", help="match the name or text exactly")
    step.add_argument("--css", help="a CSS selector, for controls with no role (--text filters it)")
    step.add_argument("--within", nargs=2, metavar=("ROLE", "NAME"), help="a container")
    step.add_argument("--fill", dest="fill_value", help="fill: the value to type")
    step.add_argument("--option", help="select: the option label to choose")
    step.add_argument("--file", help="upload: the file to set on the input")
    step.add_argument("--gone", action="store_true", help="wait: until the element is hidden")
    step.add_argument("--full", action="store_true", help="screenshot: the whole page")


def run_step(state: RunState, args: argparse.Namespace) -> int:
    target = browser.Target(
        role=args.role,
        name=args.name,
        label=args.label,
        text=args.text,
        within=tuple(args.within) if args.within else None,  # type: ignore[arg-type]  # -- argparse gives two strings
        exact=args.exact,
        css=args.css,
    )
    with browser.connect(state) as (_p, _browser, page):
        result = HANDLERS[args.action](page, state, target, args)
        url = page.url
    line = f"{datetime.now():%H:%M:%S} browser {args.action} {_describe(args)} -> {result} @ {url}"  # noqa: DTZ005 -- a local clock time in the log
    with Path(state.evidence, "steps.log").open("a", encoding="utf-8") as log:
        log.write(line + "\n")
    sys.stdout.write(line + "\n")
    return 0


def _describe(args: argparse.Namespace) -> str:
    flags = ("role", "name", "label", "text", "css", "fill_value", "option", "file")
    parts = [args.value or ""]
    parts.extend(f"--{flag}={getattr(args, flag)!r}" for flag in flags if getattr(args, flag))
    if args.within:
        parts.append(f"--within={args.within}")
    return " ".join(p for p in parts if p)


def _goto(page: Page, state: RunState, _t: browser.Target, args: argparse.Namespace) -> str:
    page.goto(browser.app_url(state, args.value or "/"))
    page.wait_for_load_state("domcontentloaded")
    return f"title {page.title()!r}"


def _click(page: Page, _s: RunState, target: browser.Target, _a: argparse.Namespace) -> str:
    target.locate(page).click()
    return "clicked"


def _fill(page: Page, _s: RunState, target: browser.Target, args: argparse.Namespace) -> str:
    target.locate(page).fill(args.fill_value or "")
    return "filled"


def _select(page: Page, _s: RunState, target: browser.Target, args: argparse.Namespace) -> str:
    # Focus first, as a seller's click would: fields that save on leaving them only save when
    # the next step (press Tab) blurs a focused select.
    select = target.locate(page)
    select.focus()
    select.select_option(label=args.option)
    return f"selected {args.option!r}"


def _press(page: Page, _s: RunState, _t: browser.Target, args: argparse.Namespace) -> str:
    page.keyboard.press(args.value)
    return "pressed"


def _wait(page: Page, _s: RunState, target: browser.Target, args: argparse.Namespace) -> str:
    target.locate(page).first.wait_for(state="hidden" if args.gone else "visible")
    return "gone" if args.gone else "visible"


def _upload(page: Page, _s: RunState, target: browser.Target, args: argparse.Namespace) -> str:
    target.locate(page).set_input_files(args.file)
    return f"set {args.file}"


def _text(page: Page, _s: RunState, target: browser.Target, args: argparse.Namespace) -> str:
    named = any((args.role, args.label, args.text, args.css))
    found = target.locate(page).first if named else page.locator("main")
    return repr(found.inner_text()[:2000])


def _snapshot(page: Page, state: RunState, _t: browser.Target, args: argparse.Namespace) -> str:
    path = Path(state.evidence, f"{args.value or 'snapshot'}.aria.yml")
    browser.aria_snapshot(page, path)
    return f"wrote {path}"


def _screenshot(page: Page, state: RunState, _t: browser.Target, args: argparse.Namespace) -> str:
    path = Path(state.evidence, f"{args.value or 'screen'}.png")
    browser.screenshot(page, path, full=args.full)
    return f"wrote {path}"


HANDLERS: dict[str, Callable[[Page, RunState, browser.Target, argparse.Namespace], str]] = {
    "goto": _goto,
    "click": _click,
    "fill": _fill,
    "select": _select,
    "press": _press,
    "wait": _wait,
    "upload": _upload,
    "text": _text,
    "snapshot": _snapshot,
    "screenshot": _screenshot,
}
