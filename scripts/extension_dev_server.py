"""Serve the app against a throwaway workspace, for trying the Chrome extension on a real
Etsy conversation without the seller's workspace.

    uv run python scripts/extension_dev_server.py --receipt 4223519925
    uv run python scripts/extension_dev_server.py --receipt 4223519925 --status proof_sent \
        --reply-receipt 4223519926 --reply "Can his ears be bigger?"

``--receipt`` is the order on the Etsy conversation to try: its order shows *Insert proof*
(``--status proof_ready``, the default). ``--reply-receipt`` adds a second order whose buyer
asked for a change, for the reply-captured state. The workspace is a copy of the test
fixture in a temporary folder, seeded by tests/support/orders.py. The extension folder is
the seller's install folder, only read, so the version check matches the loaded build.
Nothing calls Etsy, Printify or T3: no timed jobs run, and model discovery finds no CLIs.
Set the popup's App URL to the printed URL.
"""

from __future__ import annotations

import argparse
import importlib
import shutil
import sys
import tempfile
from pathlib import Path
from types import ModuleType

import uvicorn
from fastapi import FastAPI

from etsy_listings.core.ai.discovery import ModelDiscovery
from etsy_listings.core.browser_extension import install_dir
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "tests" / "fixtures" / "workspace"
STATUSES = ("awaiting_review", "proof_ready", "proof_sent")


def support(name: str) -> ModuleType:
    """tests.support: the seeders and doubles the browser tests use."""
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    return importlib.import_module(f"tests.support.{name}")


def make_workspace(
    dest: Path, receipt: int, *, status: str, reply: tuple[int, str] | None = None
) -> Workspace:
    orders = support("orders")
    shutil.copytree(FIXTURE, dest)
    orders.use_folded_shirt_photos(dest)
    workspace: Workspace = orders.seed_panel_order(dest, receipt, status=status)
    if reply is not None:
        workspace = orders.seed_panel_order(dest, reply[0], reply=reply[1])
    return workspace


def make_app(workspace: Workspace, extension_dir: Path) -> FastAPI:
    """No ``timed_jobs``: the scheduler gets no Etsy, Printify or T3 jobs."""
    return create_app(
        workspace,
        extension_dir=extension_dir,
        model_discovery=ModelDiscovery(host=support("cli_host").ScriptedCliHost()),
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--receipt", type=int, required=True)
    parser.add_argument("--status", choices=STATUSES, default="proof_ready")
    parser.add_argument("--reply-receipt", type=int)
    parser.add_argument("--reply", default="Can his ears be a little bigger?")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    folder = Path(tempfile.mkdtemp(prefix="extension-dev-")) / "workspace"
    reply = (args.reply_receipt, args.reply) if args.reply_receipt else None
    workspace = make_workspace(folder, args.receipt, status=args.status, reply=reply)
    url = f"http://localhost:{args.port}"
    print(f"workspace: {folder}\napp:       {url}  (set it as the popup's App URL)")
    print(f"orders:    {url}/orders/{args.receipt}", flush=True)
    uvicorn.run(make_app(workspace, install_dir()), host="127.0.0.1", port=args.port)


if __name__ == "__main__":
    main()
