"""A listing's layer problems, which block its whole deploy (technical design, *Validation*).

The structural facts come from :func:`layer_facts`; the core finds the reference problems, asked
per entry with layers (cached, see ``scenes.py``) and worded as the spec's *References* messages
with the gallery position: "Image 5: Pet name has no value on this listing." Warnings block like
errors (P7), and so does a picture or font file that isn't there, or a worker that fails. A
listing with no layers asks nothing, so it never starts Node.
"""

from __future__ import annotations

from dataclasses import replace

from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.listing_validation import LayerFacts, check_layers
from etsy_listings.core.config.media import layered_entries
from etsy_listings.core.layers.files import layer_facts
from etsy_listings.core.layers.renderer import shared_renderer
from etsy_listings.core.layers.scenes import EntryPreparer
from etsy_listings.core.workspace.workspace import Workspace


def checked_layers(workspace: Workspace, listing: str, config: Listing) -> LayerFacts:
    """What ``check_layers`` needs: the structural facts and the reference problems."""
    facts = layer_facts(workspace, listing, config)
    entries = layered_entries(config.media)
    if not entries:
        return facts
    prepare = EntryPreparer(workspace, listing, shared_renderer())
    prepared = [prepare(position, entry) for position, entry in entries]
    return replace(
        facts,
        references=tuple(p for found in prepared if found is not None for p in found.problems),
    )


def layer_problems(workspace: Workspace, listing: str, config: Listing) -> list[str]:
    facts = checked_layers(workspace, listing, config)
    return [issue.message for issue in check_layers(config, facts)]
