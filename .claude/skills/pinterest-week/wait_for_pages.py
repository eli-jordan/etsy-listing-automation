"""Wait until GitHub Pages serves every media file of a post turn's upload.

Reads the URLs straight from the upload's media list (`upload-N.json`), so no shell
pipeline can add a stray carriage return to them, and asks for each one until all
answer 200. Exits 0 when they do, or 1 naming a URL still failing and what it
answered once the time is up.

    python wait_for_pages.py upload-1.json
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

REQUEST_TIMEOUT_S = 20


def status(url: str) -> str:
    """The URL's HTTP status, or why it got none."""
    request = urllib.request.Request(url, method="HEAD")
    try:
        with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_S) as response:
            return str(response.status)
    except urllib.error.HTTPError as error:
        return str(error.code)
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        reason = getattr(error, "reason", error)
        return f"no answer ({reason})"


def failing(urls: list[str]) -> dict[str, str]:
    """Each URL that doesn't answer 200, with what it answered."""
    answers = {url: status(url) for url in urls}
    return {url: answer for url, answer in answers.items() if answer != "200"}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("upload", type=Path, help="the upload's media list, upload-N.json")
    parser.add_argument("--every", type=float, default=30, help="seconds between checks")
    parser.add_argument("--for", dest="limit", type=float, default=600, help="seconds to wait")
    args = parser.parse_args(argv)

    media = json.loads(args.upload.read_text(encoding="utf-8"))["media"]
    urls = [item["url"].strip() for item in media]
    deadline = time.monotonic() + args.limit
    while True:
        still = failing(urls)
        if not still:
            print(f"all {len(urls)} URLs answer 200")
            return 0
        if time.monotonic() + args.every > deadline:
            url, answer = next(iter(still.items()))
            print(f"{len(still)} of {len(urls)} URLs still failing, e.g. {url} answered {answer}")
            return 1
        print(f"{len(still)} of {len(urls)} URLs not served yet; checking again in {args.every:g}s")
        sys.stdout.flush()
        time.sleep(args.every)


if __name__ == "__main__":
    sys.exit(main())
