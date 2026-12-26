"""The public website builds, with every page and the files its pages load."""

import sys
from pathlib import Path

SITE = Path(__file__).resolve().parents[1] / "site"
sys.path.insert(0, str(SITE))

import build_site  # noqa: E402 -- site/ is not a package; the path is set above


def files(folder: Path) -> set[Path]:
    return {path.relative_to(folder) for path in folder.rglob("*") if path.is_file()}


def test_the_site_builds_with_every_page_and_asset(tmp_path: Path) -> None:
    out = tmp_path / "dist"

    build_site.build(out)

    assert Path("index.html") in files(out)
    assert files(out) == files(SITE / "pages") | {
        Path("assets") / asset for asset in files(SITE / "assets")
    }
