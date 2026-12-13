"""Install the pinned Node and the layer renderer under a given home and print that home.

CI runs this before the tests marked ``layers_node`` and exports the home as
``ETSY_LISTINGS_LAYER_RENDERER_HOME`` (P6). It goes through the app's own installer, so Node's
version and SHA-256 digests are pinned in one place, ``core/layers/runtime.py``, and a mismatched
download fails here. The bundle must be built first (``npm run build`` in src/ui).

    uv run python scripts/install_layer_renderer.py <home>
"""

from __future__ import annotations

import sys
from pathlib import Path

from etsy_listings.core.layers.runtime import LayerRuntime


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print("usage: install_layer_renderer.py <home>", file=sys.stderr)
        return 2
    home = Path(argv[0]).resolve()
    LayerRuntime(home=home).install()
    print(home)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
