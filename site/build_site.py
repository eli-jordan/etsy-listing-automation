"""Build the public website from `pages/` and `parts/` into `dist/`.

Each page is one whole HTML document. `{{footer}}` in it stands for `parts/footer.html`, and
`{{edge id="e1" above="#fff" below="#000"}}` also fills in `$id`, `$above` and `$below` there.
A part may use other parts. A link starting `~/` counts from the top of the site, whichever
folder its page is in.
"""

from __future__ import annotations

import re
import shutil
from pathlib import Path
from string import Template

SITE = Path(__file__).resolve().parent
PART = re.compile(r'\{\{([\w/-]+)((?:\s+\w+="[^"]*")*)\s*\}\}')
VALUE = re.compile(r'(\w+)="([^"]*)"')
NOT_FILLED_IN = re.compile(r"\{\{.*|\}\}|\$[A-Za-z{].*")


def fill_in(call: re.Match[str]) -> str:
    name = call[1]
    part = Template((SITE / "parts" / f"{name}.html").read_text(encoding="utf-8").strip())
    values = VALUE.findall(call[2])
    given, wanted = sorted(key for key, _ in values), sorted(part.get_identifiers())
    if given != wanted:
        raise ValueError(f"parts/{name}.html needs values for {wanted}, but was given {given}")
    return PART.sub(fill_in, part.substitute(dict(values)))


def render(page: Path) -> str:
    html = PART.sub(fill_in, page.read_text(encoding="utf-8"))
    if left := NOT_FILLED_IN.search(html):
        raise ValueError(f"{page} has a placeholder nothing fills in: {left[0]}")
    depth = len(page.relative_to(SITE / "pages").parts) - 1
    return html.replace('"~/', '"' + "../" * depth)


def build(out: Path) -> None:
    shutil.rmtree(out, ignore_errors=True)
    shutil.copytree(SITE / "assets", out / "assets")
    for page in (SITE / "pages").rglob("*.html"):
        target = out / page.relative_to(SITE / "pages")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(render(page), encoding="utf-8")


if __name__ == "__main__":
    build(SITE / "dist")
