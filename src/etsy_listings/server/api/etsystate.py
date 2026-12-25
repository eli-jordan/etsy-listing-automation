"""Which of this workspace's listings Etsy considers published, asked in one
batched request and memoised for :data:`TTL_SECONDS`; and the shop's sections,
memoised for :data:`SECTIONS_TTL_SECONDS`.

Failure is silence: with no key pair, no sign-in or an unreadable shop every
listing reads as not live, and a failed background refresh keeps the answers it
was refreshing."""

from __future__ import annotations

import os
import sqlite3
import threading
import time
from collections.abc import Callable, Iterable, Mapping
from contextlib import suppress
from pathlib import Path
from typing import Protocol

from etsy_listings.core.clients.etsy.listings import BATCH_LIMIT, EtsyListingClient
from etsy_listings.core.clients.etsy.models import ShopSection
from etsy_listings.core.clients.etsy.tokens import EtsyAuthError, EtsyRefreshBusyError
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.config.secrets import MissingCredentialError
from etsy_listings.core.engine.status import is_live_etsy_state
from etsy_listings.core.keyed_locks import KeyedLocks
from etsy_listings.core.workspace.sqlite import cache_db_at

TTL_SECONDS = 30.0
"""How long a fetched state is reused without asking again: the longest a
listing published in another tab stays badged ``deployed``, and long enough
that a burst of autosaves costs one Etsy request."""

SECTIONS_TTL_SECONDS = 120.0
"""How long the shop's sections are reused; adding one here forgets them at once."""

Clock = Callable[[], float]

ClientFor = Callable[[Path], EtsyListingClient]
"""How to build the listing client that asks: ``app_state.clients``' factory."""

Background = Callable[[Callable[[], None]], None]
"""How a refresh is run behind the read that needed it: a daemon thread in a
real host, a list a test runs when it chooses."""

_NEVER = float("-inf")
"""When a state read back from disk was fetched, on the memo's clock: always past the TTL."""


class StateStore(Protocol):
    """Where fetched states outlive the process."""

    def load(self, listing_ids: Iterable[int]) -> dict[int, str | None]: ...

    def save(self, states: Mapping[int, str | None]) -> None: ...


class CachedStates:
    """States kept in the workspace's ``.cache/cache.db``; an unreadable database is empty."""

    def __init__(self, cache_db_file: Path) -> None:
        self._path = cache_db_file

    def load(self, listing_ids: Iterable[int]) -> dict[int, str | None]:
        ids = sorted(set(listing_ids))
        if not ids:
            return {}

        def query(conn: sqlite3.Connection) -> list[tuple[int, str | None]]:
            marks = ",".join("?" * len(ids))
            return conn.execute(
                f"SELECT listing_id, state FROM etsy_states WHERE listing_id IN ({marks})",
                ids,
            ).fetchall()

        with suppress(OSError, sqlite3.Error):
            return dict(cache_db_at(self._path).read_with_recovery(query))
        return {}

    def save(self, states: Mapping[int, str | None]) -> None:
        fetched_at = time.time()
        rows = [(listing_id, state, fetched_at) for listing_id, state in states.items()]

        def persist(conn: sqlite3.Connection) -> None:
            conn.executemany(
                "INSERT OR REPLACE INTO etsy_states (listing_id, state, fetched_at) "
                "VALUES (?, ?, ?)",
                rows,
            )

        with suppress(OSError, sqlite3.Error):
            cache_db_at(self._path).write_with_recovery(persist)


_Memo = dict[int, tuple[float, str | None]]

_memos: dict[str, _Memo] = {}
"""workspace root -> listing id -> (when fetched, Etsy ``state`` or ``None``).
Process-wide rather than per-request: the whole point is that two requests a
second apart share an answer. The raw state is what delete/retire badges need
(inactive vs expired vs sold_out); :func:`live_listing_ids` still collapses it."""

_memos_lock = threading.Lock()
"""Guards :data:`_memos` and every memo in it: background refreshes write while requests read."""

_refreshing: set[tuple[str, int]] = set()
"""Ids a background refresh is already asking about, so a table polled every
half second starts one refresh, not one per poll."""

_refreshing_lock = threading.Lock()

_SectionsKey = tuple[str, int]


def _in_a_thread(work: Callable[[], None]) -> None:
    threading.Thread(target=work, name="etsy-states-refresh", daemon=True).start()


def _root_key(root: Path) -> str:
    return os.path.normcase(str(root))


def etsy_states(  # noqa: PLR0913 -- every argument after client_for is a test seam or the stale_ok switch
    root: Path,
    listing_ids: Iterable[int],
    *,
    client_for: ClientFor,
    now: Clock = time.monotonic,
    stale_ok: bool = False,
    background: Background = _in_a_thread,
    store: StateStore | None = None,
) -> dict[int, str | None]:
    """Each of ``listing_ids``' Etsy ``state``, or ``None`` when unknown.

    Unmemoised ids are fetched in one batch. With ``stale_ok``, any answer
    past the TTL, or one ``store`` kept from an earlier process, is returned
    and refreshed by ``background`` together with the workspace's other
    expired answers; only a caller that draws states, never one that decides
    on one, passes it.
    """
    wanted = set(listing_ids)
    if not wanted:
        return {}
    with _memos_lock:
        memo = _memos.setdefault(_root_key(root), {})
    moment = now()
    found = _remembered(memo, wanted, moment, TTL_SECONDS)
    stale: set[int] = set()
    if stale_ok:
        _recall(memo, wanted, store)
        usable = _known(memo, wanted - found.keys())
        stale = set(usable)
        found |= usable
    missing = wanted - found.keys()
    asker = _Asker(root, memo, client_for, store)
    if missing:
        found |= asker.ask_and_keep(missing | stale, moment)
    elif stale:
        extra_budget = max(0, BATCH_LIMIT - len(stale))
        extra = sorted(_expired(memo, moment) - stale)[:extra_budget]
        _refresh_behind(asker, stale | set(extra), now=now, background=background)
    return found


def remembered_states(
    root: Path, listing_ids: Iterable[int], store: StateStore
) -> dict[int, str | None]:
    """The states this process or ``store`` already knows. Etsy is never asked, not even in the
    background."""
    wanted = set(listing_ids)
    with _memos_lock:
        memo = _memos.setdefault(_root_key(root), {})
    _recall(memo, wanted, store)
    return _known(memo, wanted)


def live_listing_ids(
    root: Path,
    listing_ids: Iterable[int],
    *,
    client_for: ClientFor,
    now: Clock = time.monotonic,
) -> set[int]:
    return {
        i
        for i, state in etsy_states(root, listing_ids, client_for=client_for, now=now).items()
        if is_live_etsy_state(state)
    }


def _remembered(memo: _Memo, ids: set[int], moment: float, max_age: float) -> dict[int, str | None]:
    with _memos_lock:
        return {i: memo[i][1] for i in ids if i in memo and moment - memo[i][0] < max_age}


def _known(memo: _Memo, ids: set[int]) -> dict[int, str | None]:
    with _memos_lock:
        return {i: memo[i][1] for i in ids if i in memo}


def _expired(memo: _Memo, moment: float) -> set[int]:
    with _memos_lock:
        return {i for i, (fetched, _) in memo.items() if moment - fetched >= TTL_SECONDS}


def _recall(memo: _Memo, wanted: set[int], store: StateStore | None) -> None:
    if store is None:
        return
    with _memos_lock:
        ids = wanted - memo.keys()
    if not ids:
        return
    loaded = store.load(ids)
    with _memos_lock:
        for listing_id, state in loaded.items():
            memo.setdefault(listing_id, (_NEVER, state))


def _memorise(memo: _Memo, answers: Mapping[int, str | None], moment: float) -> None:
    with _memos_lock:
        for listing_id, state in answers.items():
            memo[listing_id] = (moment, state)


class _Asker:
    def __init__(
        self, root: Path, memo: _Memo, client_for: ClientFor, store: StateStore | None
    ) -> None:
        self.root = root
        self.memo = memo
        self._client_for = client_for
        self._store = store

    def ask_and_keep(self, listing_ids: set[int], moment: float) -> dict[int, str | None]:
        asked = sorted(listing_ids)
        states = _ask(self._client_for(self.root), asked)
        answers: dict[int, str | None] = dict.fromkeys(asked)
        if states is not None:
            answers |= states
            self.keep(answers)
        _memorise(self.memo, answers, moment)
        return answers

    def refresh(self, listing_ids: list[int], now: Clock) -> None:
        states = _ask(self._client_for(self.root), listing_ids)
        if states is None:
            return
        answers = {listing_id: states.get(listing_id) for listing_id in listing_ids}
        _memorise(self.memo, answers, now())
        self.keep(answers)

    def keep(self, answers: Mapping[int, str | None]) -> None:
        if self._store is not None:
            self._store.save(answers)


def _refresh_behind(
    asker: _Asker, listing_ids: set[int], *, now: Clock, background: Background
) -> None:
    root = _root_key(asker.root)
    with _refreshing_lock:
        claimed = {(root, i) for i in listing_ids} - _refreshing
        _refreshing.update(claimed)
    if not claimed:
        return

    def refresh() -> None:
        try:
            asker.refresh(sorted(listing_id for _, listing_id in claimed), now)
        finally:
            with _refreshing_lock:
                _refreshing.difference_update(claimed)

    background(refresh)


def _ask(client: EtsyListingClient, listing_ids: list[int]) -> dict[int, str] | None:
    try:
        return client.listing_states(listing_ids)
    except (EtsyApiError, EtsyAuthError, EtsyRefreshBusyError, MissingCredentialError):
        return None


def shop_sections(
    root: Path,
    shop_id: int,
    fetch: Callable[[], list[ShopSection]],
    *,
    now: Clock = time.monotonic,
) -> list[ShopSection]:
    """The shop's sections, asking ``fetch`` at most once per :data:`SECTIONS_TTL_SECONDS`;
    callers that arrive while it runs share its answer. A failed ``fetch`` raises and is not
    remembered."""
    return _SECTIONS.get((_root_key(root), shop_id), fetch, now)


class _Sections:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._held: dict[_SectionsKey, tuple[float, list[ShopSection]]] = {}
        self._generation = 0
        self._fetching: KeyedLocks[_SectionsKey] = KeyedLocks()

    def get(
        self, key: _SectionsKey, fetch: Callable[[], list[ShopSection]], now: Clock
    ) -> list[ShopSection]:
        held = self._fresh(key, now())
        if held is not None:
            return held
        with self._fetching.hold(key):
            held = self._fresh(key, now())
            if held is not None:
                return held
            with self._lock:
                generation = self._generation
            sections = fetch()
            fetched = now()
            with self._lock:
                # A forget while fetch ran may describe a change this answer predates.
                if generation == self._generation:
                    self._held[key] = (fetched, list(sections))
            return sections

    def _fresh(self, key: _SectionsKey, moment: float) -> list[ShopSection] | None:
        with self._lock:
            held = self._held.get(key)
        if held is None or moment - held[0] >= SECTIONS_TTL_SECONDS:
            return None
        return list(held[1])

    def forget(self, key: _SectionsKey | None = None) -> None:
        with self._lock:
            if key is None:
                self._held.clear()
            else:
                self._held.pop(key, None)
            self._generation += 1


_SECTIONS = _Sections()


def forget_sections(root: Path, shop_id: int) -> None:
    _SECTIONS.forget((_root_key(root), shop_id))


def forget() -> None:
    """Drop the memos. For tests, and for a caller that has just changed which
    workspace this process serves."""
    with _memos_lock:
        _memos.clear()
    with _refreshing_lock:
        _refreshing.clear()
    _SECTIONS.forget()
