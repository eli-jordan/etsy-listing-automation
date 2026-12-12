"""SPIKE, throwaway: serve this folder with the MIME types ES modules need."""

import functools
import http.server
import sys
from pathlib import Path

Handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(Path(__file__).parent / "dist"))
Handler.func.extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript", ".js": "text/javascript", ".svg": "image/svg+xml", ".ttf": "font/ttf"}
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1]) if len(sys.argv) > 1 else 8202), Handler).serve_forever()
