"""Hatchling wheel hook: builds the React application in ``src/ui`` from locked
dependencies and maps its ``dist/`` into the Python package.

Every release wheel rebuilds its SPA with ``npm ci`` and carries it at the
package asset directory configured as ``assets-dir``; installing that wheel
needs no Node and no checkout. It also carries the layer renderer's bundle
(``dist-renderer/render.mjs``) and the renderer's own package.json and lockfile
at ``renderer-dir``, which ``etsy-listings setup`` installs with a pinned Node
(``core/layers/runtime.py``), and the editor's seed components at ``seeds-file``,
which ``core/layers/seeds.py`` reads. Editable installs map nothing: the server
falls back to the checkout's ``src/ui/dist``, reusing existing assets or
building them when npm is available, and otherwise allow Python-only
development with an actionable warning.
"""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

from hatchling.builders.hooks.plugin.interface import BuildHookInterface


class FrontendBuildHook(BuildHookInterface):  # type: ignore[type-arg]
    def initialize(self, version: str, build_data: dict[str, Any]) -> None:
        frontend_dir = Path(self.root) / self.config["frontend-dir"]
        dist_dir = frontend_dir / "dist"
        # Editable installs may reuse a developer's build. Release wheels must
        # rebuild: directory existence cannot prove which sources made it.
        if version == "editable" and dist_dir.is_dir():
            return

        npm = shutil.which("npm")
        if npm is None:
            if version != "editable":
                raise RuntimeError("npm is required to build current frontend assets for a wheel")
            self.app.display_warning(
                "npm not found on PATH; skipping the frontend build. The "
                "etsy-listings package will still install, but `ui` will serve "
                f"no frontend until dist/ exists (run `npm run build` in "
                f"{self.config['frontend-dir']} manually)."
            )
            return

        command = _npm_command(npm)
        self.app.display_info("building frontend from package-lock.json")
        subprocess.run([*command, "ci", "--no-audit", "--no-fund"], cwd=frontend_dir, check=True)
        subprocess.run([*command, "run", "build"], cwd=frontend_dir, check=True)
        if version == "editable":
            return

        if not (dist_dir / "index.html").is_file():
            raise RuntimeError(f"the frontend build produced no {dist_dir / 'index.html'}")
        build_data["force_include"][str(dist_dir)] = self.config["assets-dir"]
        seeds = frontend_dir / "src" / "layers" / "core" / "seeds.json"
        build_data["force_include"][str(seeds)] = self.config["seeds-file"]
        self._include_renderer(frontend_dir, build_data["force_include"])

    def _include_renderer(self, frontend_dir: Path, include: dict[str, str]) -> None:
        renderer = {
            "render.mjs": frontend_dir / "dist-renderer" / "render.mjs",
            "package.json": frontend_dir / "renderer" / "package.json",
            "package-lock.json": frontend_dir / "renderer" / "package-lock.json",
        }
        for name, source in renderer.items():
            if not source.is_file():
                raise RuntimeError(f"the frontend build produced no {source}")
            include[str(source)] = f"{self.config['renderer-dir']}/{name}"


def _npm_command(npm: str) -> list[str]:
    # Cygwin's npm launcher is a shell script, which Windows Python cannot
    # execute. Node's bundled CLI also avoids cmd.exe quoting on Windows.
    if sys.platform != "win32":
        return [npm]
    node = shutil.which("node")
    cli = Path(npm).parent / "node_modules" / "npm" / "bin" / "npm-cli.js"
    if node is None or not cli.is_file():
        raise RuntimeError("Node and its bundled npm CLI are required to build the frontend")
    return [node, str(cli)]
