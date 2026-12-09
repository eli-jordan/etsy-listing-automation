"""Every animation the app names has its `@keyframes`.

A missing `@keyframes` fails silently: the browser drops the animation, so
Admin's saving and backup spinners sat still from the day they shipped.
"""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "src" / "ui" / "src"

_KEYWORDS = {"none", "inherit", "initial", "unset"}
_NAMED = re.compile(r"animation(?:-name)?:\s*([a-z][a-z0-9-]*)|animate-\[([a-z][a-z0-9-]*)")
_DEFINED = re.compile(r"@keyframes\s+([a-z][a-z0-9-]*)")


def _sources() -> str:
    paths = (p for p in APP.rglob("*") if p.suffix in {".css", ".ts", ".tsx"})
    return "\n".join(p.read_text(encoding="utf-8") for p in paths)


def test_every_named_animation_has_its_keyframes() -> None:
    sources = _sources()
    named = {a or b for a, b in _NAMED.findall(sources)} - _KEYWORDS
    defined = set(_DEFINED.findall(sources))

    assert named, "found no animations; the pattern no longer matches the app's CSS"
    assert named - defined == set()
