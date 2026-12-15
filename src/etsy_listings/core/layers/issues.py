"""Reference issues as deploy blockers (technical design, *Validation*, the reference half).

The core finds them; :func:`layer_issues` asks the worker per entry with layers (cached, see
``scenes.py``) and words each as the spec's *References* messages do, naming the gallery
position: "Image 5: Pet name has no value on this listing." Warnings block like errors (P7),
and so does a picture or font file that isn't there, or a worker that fails. A listing with no
layers asks nothing, so it never starts Node.
"""

from __future__ import annotations

from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.media import layered_entries
from etsy_listings.core.layers.renderer import LayerRenderer, shared_renderer
from etsy_listings.core.layers.scenes import EntryPreparer
from etsy_listings.core.workspace.workspace import Workspace


def layer_issues(
    workspace: Workspace, listing: str, config: Listing, renderer: LayerRenderer | None = None
) -> tuple[str, ...]:
    entries = layered_entries(config.media)
    if not entries:
        return ()
    prepare = EntryPreparer(workspace, listing, renderer or shared_renderer())
    problems: list[str] = []
    for position, entry in entries:
        prepared = prepare(position, entry)
        if prepared is not None:
            problems += prepared.problems
    return tuple(problems)
