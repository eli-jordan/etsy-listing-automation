"""Compare two computed-style snapshots written by tests/browser/test_style_snapshot.py.

Usage: ``uv run python scripts/style_diff.py <before-dir> <after-dir> [--limit N]``. Prints each
screen state whose elements, computed styles or focused element differ, and exits 1 when any do.
Custom properties are left out: they show only through the properties that read them, and
Tailwind registers its own ``--tw-*`` ones on every element.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SLOTS = ("", "::before", "::after", "::placeholder")


def _load(path: Path) -> dict[str, Any]:
    data: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    return data


def _style(snapshot: dict[str, Any], ids: list[int | None], slot: int) -> dict[str, str] | None:
    index = ids[slot]
    if index is None:
        return None
    style: dict[str, str] = snapshot["styles"][index]
    return {name: value for name, value in style.items() if not name.startswith("--")}


def _property_lines(key: str, before: dict[str, str], after: dict[str, str]) -> list[str]:
    names = sorted(set(before) | set(after))
    return [
        f"  {key}  {name}: {before.get(name, '<default>')} -> {after.get(name, '<default>')}"
        for name in names
        if before.get(name) != after.get(name)
    ]


def _element_lines(
    key: str, old: list[int | None], new: list[int | None], a: Any, b: Any
) -> list[str]:
    lines: list[str] = []
    for slot, label in enumerate(SLOTS):
        before, after = _style(a, old, slot), _style(b, new, slot)
        if before == after:
            continue
        if before is None or after is None:
            lines.append(f"  {key}{label}: {'added' if before is None else 'removed'}")
        else:
            lines.extend(_property_lines(key + label, before, after))
    return lines


def diff_state(a: dict[str, Any], b: dict[str, Any]) -> list[str]:
    old, new = a["elements"], b["elements"]
    lines = [] if a["focused"] == b["focused"] else [f"  focus: {a['focused']} -> {b['focused']}"]
    lines += [f"  {key}: only before" for key in sorted(old.keys() - new.keys())]
    lines += [f"  {key}: only after" for key in sorted(new.keys() - old.keys())]
    for key in sorted(old.keys() & new.keys()):
        lines.extend(_element_lines(key, old[key], new[key], a, b))
    return lines


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--limit", type=int, default=40, help="lines shown per state")
    args = parser.parse_args(argv)
    before = {p.name for p in args.before.glob("*.json")} | {
        p.name for p in args.before.glob("*.skipped")
    }
    after = {p.name for p in args.after.glob("*.json")} | {
        p.name for p in args.after.glob("*.skipped")
    }
    changed = 0
    for name in sorted(before ^ after):
        print(f"{name}: only in {'before' if name in before else 'after'}")
        changed += 1
    for name in sorted(n for n in before & after if n.endswith(".json")):
        lines = diff_state(_load(args.before / name), _load(args.after / name))
        if lines:
            changed += 1
            print(f"{name}: {len(lines)} differences")
            print("\n".join(lines[: args.limit]))
    print(f"{changed} of {len(before | after)} states differ")
    return 1 if changed else 0


if __name__ == "__main__":
    sys.exit(main())
