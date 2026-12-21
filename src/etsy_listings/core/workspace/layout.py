"""The names of everything in a workspace tree; only ``Workspace`` joins them."""

from __future__ import annotations

SHOP_FILE = "shop.yaml"
EXCEPTIONS_FILE = "exceptions.yaml"
SETTINGS_FILE = "settings.yaml"
"""The seller's tunable settings -- today the market scoring weights
(features/market-seo-20260924/spec.md, *Scoring*). Optional: absent means every default."""
PINTEREST_FILE = "pinterest.yaml"
"""Weekly Pinterest pins: the schedule, balance, mix, scene budget, agent, posting and the
seller's occasions (Pinterest technical design, *Configuration*). Optional: absent means every
default, the seeded occasions included, until the first save writes them."""
ENV_FILE = ".env"
AUTH_DIR = ".auth"
ETSY_TOKENS_FILE = "etsy-tokens.json"
"""Inside :data:`AUTH_DIR`. Separate from ``.env`` because its contents are
written by this tool rather than pasted by the user, and rewritten on every
refresh."""
CACHE_DIR = ".cache"
PROMPTS_DIR = "prompts"
SEO_PROMPT_FILE = "seo.md"
"""Inside :data:`PROMPTS_DIR`. Plain seller-editable instruction text the AI
SEO feature appends its delimited JSON context and response schema to
(``ai/prompt.py``) -- `setup` seeds a packaged default only when this file is
absent, and never overwrites seller content."""
BRIEF_PROMPT_FILE = "brief.md"
"""Inside :data:`PROMPTS_DIR`, and everything said about
:data:`SEO_PROMPT_FILE` applies unchanged. This is the prompt that drafts a
listing brief from its design image when a design is attached; a
workspace without it can still use AI Mode by hand, so its absence disables
only the automatic draft."""
MARKET_QUERIES_PROMPT_FILE = "market-queries.md"
"""Inside :data:`PROMPTS_DIR`, seeded like the other two. The prompt that turns
a brief, a design and the garment's display title into three Etsy buyer
searches for market research (features/market-seo-20260924/spec.md, *Query extraction*)."""
GARMENT_PROFILES_DIR = "garment-profiles"
PRICING_PLANS_DIR = "pricing-plans"
DESIGNS_DIR = "designs"
TEST_DESIGNS_DIR = "test-designs"
"""Calibration aids, kept apart from ``designs/``. These are throwaway targets
you judge a template's geometry and lighting against, not artwork any listing
ships -- mixing them into ``designs/`` would put non-products in the one
directory that is meant to hold only products."""
MOCKUP_TEMPLATES_DIR = "mockup-templates"
COMMON_MEDIA_DIR = "common-media"
STICKERS_DIR = "stickers"
"""The seller's own stickers, PNG files any image's layers can use. Apart from
:data:`COMMON_MEDIA_DIR`, whose files a listing's gallery offers to send to Etsy."""
COMMON_COPY_DIR = "common-copy"
"""Reusable `description` bodies, one Markdown file per shared paragraph.
Sibling to `COMMON_MEDIA_DIR` -- both hold
content shared across listings -- but never confused with it: this directory
holds text a `description.ref` resolves to, not pictures a listing's `media:`
uploads."""
BUYER_MESSAGES_DIR = f"{COMMON_COPY_DIR}/buyer_messages"
"""Buyer message templates for custom listings: the shop's ``default-<kind>.md`` file for each
message, which `setup` copies in, and any the seller adds."""
FOLLOW_UP_MESSAGES_DIR = f"{COMMON_COPY_DIR}/follow_up_messages"
"""The shipped note, the delivered check-in and the review request every order gets, one file
each."""
LISTINGS_DIR = "listings"
LISTING_LAYERS_DIR = "layers"
"""Inside a listing's directory: ``<entry id>.yaml``, each gallery image's layers."""
GRAPHIC_COMPONENTS_DIR = "graphic-components"
"""Shop-wide, one ``<id>.yaml`` per graphic component (layer editor spec, *Storage*)."""
LISTING_TEMPLATES_DIR = "listing-templates"
"""ADR-0047: a listing's reusable production settings, one directory per listing
template. A sibling of :data:`LISTINGS_DIR`, never inside it, which is what
keeps a listing template out of listing discovery, ``plan --all`` and deploy
without a filter anywhere (spec, *Product invariants* 1)."""
# Per order, inside STATE_DIR/ORDERS_DIR/<receipt_id>/
ORDER_FILE = "order.json"
"""Legacy, like :data:`ORDER_EVENTS_FILE`: orders live in :data:`STATE_DB_FILE` (ADR-0078). Only
``state_import`` reads either, and retention deletes a cleared order's."""
ORDER_EVENTS_FILE = "events.jsonl"
"""Legacy: the order's history, one JSON event per line."""
ORDER_PHOTO_DIR = "photo"
ORDER_CROP_FILE = "crop.png"
"""Inside :data:`ORDER_PHOTO_DIR`: the photo check's crop to the subject."""
ORDER_VERSIONS_DIR = "versions"
ORDER_PROOFS_DIR = "proofs"
ORDER_PRINT_DIR = "print"
ORDER_SUPPLIED_PRINT_FILE = "supplied.png"
"""Inside :data:`ORDER_PRINT_DIR`: a print file the design agent supplied by hand, which
prints instead of the approved version (technical design, *Print files and fulfilment*)."""
ORDER_SUPPLIED_PRINT_META = "supplied.json"
"""Beside :data:`ORDER_SUPPLIED_PRINT_FILE`: the version it was made for, so a later
version's approval doesn't print it."""
ORDER_PRINT_FILE = "print.png"
"""Inside :data:`ORDER_PRINT_DIR`: the print file that passed its gates, a copy of
the approved version or of a supplied one; the one Printify gets (plan PR 17) and the one kept
for reprints, after the versions are cleared."""
ORDER_RUNS_DIR = "runs"

SIMULATOR_DIR = "simulator"
"""A buyer-simulator workspace's own records: the fake buyers' conversations, the fake Etsy
receipts and Printify orders, and the photos and files sent in those conversations. Only
a workspace that ``etsy-listings simulator`` copied has it."""
SIMULATOR_MARKER_FILE = "workspace.json"
"""Inside :data:`SIMULATOR_DIR`: which live workspace this copy came from, and when."""
SIMULATOR_STATE_FILE = "state.json"
SIMULATOR_UPLOADS_DIR = "uploads"

STATE_DIR = ".state"
"""The server's own records about the workspace that must outlive a restart
but are not the seller's content."""
PINTEREST_DIR = "pinterest"
"""Inside :data:`STATE_DIR`: one folder per pin week, ``<Monday>/media/`` for its pins' images and
``<Monday>/run/`` for the agent's files; the daily retention job deletes weeks older than 8 weeks
(Pinterest technical design, *Media and rendering*)."""
STATE_DB_FILE = "state.db"
"""Durable operational state SQLite database inside :data:`STATE_DIR` (ADR-0078)."""
STATE_SNAPSHOT_FILE = "state.snapshot.db"
"""Consistent single-file snapshot of :data:`STATE_DB_FILE` written before restic runs
(ADR-0078)."""
LEGACY_BACKUP_DIR = "legacy-backup"
"""Inside :data:`STATE_DIR`: untouched copies of legacy JSON/JSONL records archived after import
into :data:`STATE_DB_FILE` (ADR-0078)."""
# This file and the five below are legacy: the records live in STATE_DB_FILE's ``kv_state`` and only
# ``state_import`` reads the files (ADR-0078).
SCHEDULE_FILE = "schedule.json"
"""Inside :data:`STATE_DIR`: each timed job's last completed run (ADR-0067)."""
RECEIPTS_FILE = "receipts-sync.json"
"""Inside :data:`STATE_DIR`: when intake last read the shop's receipts, so a restart
asks Etsy only for what changed since."""
INTAKE_HEALTH_FILE = "intake-health.json"
"""Inside :data:`STATE_DIR`: how many order syncs with Etsy failed in a row, and why the
last one did."""
FOLLOW_UPS_SYNC_FILE = "follow-ups-sync.json"
"""Inside :data:`STATE_DIR`: when the follow-ups sync last ran, whether it failed, and the
listings' images. Its ``read_at`` from before the one intake (ADR-0070) is read once."""
EXTENSION_HEALTH_FILE = "extension-health.json"
"""Inside :data:`STATE_DIR`: the Chrome extension's last capture report, and its alert."""
SEND_WATCH_FILE = "send-watch.json"
"""Inside :data:`STATE_DIR`: the orders whose conversations the extension checks every minute
after a send it can't see (a phone's)."""
ORDERS_DIR = "orders"
"""Inside :data:`STATE_DIR` (ADR-0063, ADR-0070): one folder per Etsy receipt,
``.state/orders/<receipt_id>/``. Not cache: an order is the seller's real state and lasts
days, so ``.state`` is backed up. At the workspace's top level before 2026-12-08."""
CONVERSATIONS_DIR = "conversations"
"""Inside :data:`STATE_DIR` (ADR-0069): legacy, one ``<receipt_id>.jsonl`` of the buyer's words per
Etsy receipt. Conversations live in :data:`STATE_DB_FILE` (ADR-0078): only ``state_import`` reads
these files, and retention deletes a cleared order's."""
BATCHES_DIR = "batches"
"""Inside :data:`STATE_DIR` (ADR-0071): confirmed batches. The record is in
:data:`STATE_DB_FILE`; ``<id>.json`` is legacy, read only by ``state_import`` (ADR-0078).
``<id>/`` keeps the frozen listing template for Retry, plus the upload of any row whose creation
failed, so the staging session can go. In ``.cache/`` before 2026-12-08."""
PROPOSALS_DIR = "proposals"
"""Inside :data:`STATE_DIR` (ADR-0071): legacy, read only by ``state_import``: proposals live
in :data:`STATE_DB_FILE` (ADR-0078). The latest AI SEO proposal per listing,
``<listing>.json``, with the seller's accept or dismiss choice per section until it is
applied (ADR-0049). The exact name, like the market snapshot, so two listings that differ
only in case -- possible on a case-sensitive filesystem -- never share a record. Moves and
goes with the listing. In ``.cache/`` before 2026-12-08."""
PUSH_DIR = "push"
"""Inside :data:`STATE_DIR` (ADR-0072): legacy, read only by ``state_import``: the server's VAPID
key, the devices that receive push notifications, and what was last pushed (ADR-0078)."""
MIGRATIONS_DIR = "migrations"
"""Inside :data:`STATE_DIR`: a copy of every file a retired one-off migration rewrote, one folder
per run (ADR-0073); retention still clears a buyer's files from them."""

# Per listing, inside LISTINGS_DIR/<name>/
LISTING_FILE = "listing.yaml"
GENERATED_FILE = "generated.yaml"
LOCK_FILE = "state.lock.json"
LISTING_SAMPLES_DIR = "samples"
"""Plan PR 19: the Customisation tab's samples, pretend orders for checking the setup. One
folder each (``samples/<id>/``: :data:`SAMPLE_FILE`, the photo answer and ``proofs/``), and
``samples/runs/<run_id>/`` for the ``samples`` design runs. Not the listing's media."""
SAMPLE_FILE = "sample.json"

# Per mockup template and per listing template: the directory says which kind.
TEMPLATE_FILE = "template.yaml"
RENDERER_DIR = "_renderer"
"""Inside MOCKUP_TEMPLATES_DIR/<name>/: every file the app writes for a
mockup template besides ``template.yaml``, so the seller's photos and config
are all that is visible at the top level."""
DERIVED_DIR = "derived"
"""Inside RENDERER_DIR."""
LISTING_TEMPLATE_ASSETS_DIR = "assets"
"""Inside LISTING_TEMPLATES_DIR/<name>/: the listing-local media Save as
listing template copied, which its ``./assets/...`` refs name. ADR-0047
calls it ``TEMPLATE_ASSETS_DIR``; qualified here because a bare "template"
means a mockup template (spec, *Terms*)."""

# Inside CACHE_DIR: derived data, safe to wipe (ADR-0071). Losing any of it costs only the
# time or credits to make it again; a record the app or the seller relies on goes in STATE_DIR.
CATALOG_DIR = "catalog"
DESIGN_BACKDROPS_DIR = "design-backdrops"
"""One ``<sha256>.txt`` per design file's path and version: ``light`` or ``dark``, the
backdrop a list draws it on."""
RENDERS_DIR = "renders"
PREVIEWS_DIR = "previews"
"""ADR-0040: full-size renders `plan` produces ahead of `apply`, content-addressed
by `scene_hash` under `PREVIEWS_DIR/<listing>/<template>/`. Sibling to
`RENDERS_DIR` rather than nested inside it -- a preview is not yet an applied
render, and either must be wipeable without the other."""
SCENES_DIR = "scenes"
"""Composed scenes, bare or with an image's layers, one PNG per identity, shared by every
listing and template (``core/preparation/scene_cache.py``). Least recently
read go first past a byte budget, so nothing here follows a listing."""
LAYER_RENDERS_DIR = "layer-renders"
"""An image's layers drawn over its scene, ``LAYER_RENDERS_DIR/<listing>/<entry id>.png``. Its own
folder rather than one inside ``RENDERS_DIR/<listing>``, whose folders are template names."""
LAYER_PREVIEWS_DIR = "layer-previews"
"""Like ``PREVIEWS_DIR``, content-addressed:
``LAYER_PREVIEWS_DIR/<listing>/<entry id>-<hash>.png``."""
LAYER_ISSUES_DIR = "layers/issues"
"""The layer renderer's answer to ``issues`` per scene, ``<hash>.json`` (``core/layers/images.py``):
re-asking costs a Node start, so an unchanged listing validates without one."""
FONTS_DIR = "fonts"
"""Font files the layers use, ``<Family-Name>-<weight>.ttf`` (``core/layers/fonts.py``)."""
MOCKUP_CUTOUTS_DIR = "mockup-cutouts"
"""Key-colour cutouts of the style references mockup previews print, one PNG per file version;
safe to wipe."""
PIXEL_DIGESTS_DIR = "pixel-digests"
"""Pixel digests of photos and designs, kept across restarts for the Listing
Images preview (``core/preparation/scene_cache.py``, ``RememberedDigests``).
One small JSON file per file and kind; safe to wipe."""
MARKET_DIR = "market"
"""Market-informed SEO's caches (features/market-seo-20260924/spec.md, *Cache*), each a directory
inside it: :data:`MARKET_SEARCH_DIR` and :data:`MARKET_STATS_DIR` hold the
7-day Etsy caches, :data:`MARKET_SNAPSHOTS_DIR` the latest research per
listing (``{name}.json``), which moves and goes with the listing as
``RENDERS_DIR/<listing>`` does."""
MARKET_SEARCH_DIR = "search"
MARKET_STATS_DIR = "stats"
MARKET_SNAPSHOTS_DIR = "snapshots"
TELEMETRY_DIR = "telemetry"
TELEMETRY_FILE = "telemetry.db"
"""Inside :data:`TELEMETRY_DIR`, in the cache (ADR-0076): how long the app's work took, kept 30
days. Left out of backups: it changes constantly and nothing depends on it."""
STAGING_DIR = "staging"
"""Batch creation's staging sessions, one directory per session:
:data:`STAGING_SESSION_FILE`, the frozen listing template's own files in
:data:`FROZEN_TEMPLATE_DIR` and every upload in :data:`STAGING_UPLOADS_DIR`
as ``<sha256>.png``. Cache, not workspace data: a session expires seven days
after its last edit, and clearing ``.cache`` loses only unconfirmed uploads. Confirming one
moves what it still needs into :data:`BATCHES_DIR`."""
STAGING_SESSION_FILE = "session.json"
STAGING_UPLOADS_DIR = "uploads"
STAGING_ARCHIVE_FILE = "upload.zip"
"""A dropped ZIP while its PNGs are read out of it, and gone before the
session is saved (spec, *Frozen staging*; ADR-0051)."""
FROZEN_TEMPLATE_DIR = "template"
"""Inside a staging session's or a batch's directory: the listing
template's owned files as they were when staging began, where the frozen
document's ``./`` refs resolve (spec, *Frozen staging*)."""
AI_IMAGES_DIR = "ai-images"
"""Designs flattened onto an opaque background for an AI provider to look at
(``core/ai/viewable.py``), one directory per source content hash."""
CACHE_DB_FILE = "cache.db"
"""Derived metadata and index SQLite database inside :data:`CACHE_DIR` (ADR-0078)."""
FX_CACHE_FILE = "fx.json"

ROOT_ENV_VAR = "ETSY_LISTINGS_ROOT"

# Inside RENDERER_DIR: durable calibration assets, not cache (ADR-0054).
RENDERER_SETTINGS_FILE = "renderer-settings.json"
CALIBRATION_TRANSACTION_DIR = "calibration-transaction"
CALIBRATION_RECEIPT_FILE = "calibration-receipt.json"
MASKS_DIR = "masks"
AUTOMATIC_MASK_FILE = "automatic.png"
EDITED_MASK_FILE = "edited.png"
MASK_METADATA_FILE = "metadata.json"
PREPARATION_DIR = "preparation"
BRUSHES_DIR = "brushes"

MAPS_DIR = "maps"
MAP_CURRENT_FILE = "current.json"
MAP_GENERATIONS_DIR = "generations"
MAP_STAGING_DIR = "staging"
MAP_MANIFEST_FILE = "manifest.json"
