"""`server/api/etsystate`'s memo: how often the listings UI is allowed to ask Etsy
which of its listings are published.

The memo is the reason the status badge can be resolved on every read.
``GET /api/listings/{name}`` is also what every autosave PATCH answers with,
so without it a keystroke burst in the editor would be a round trip apiece.
"""

from __future__ import annotations

import threading
from collections.abc import Callable, Iterable, Mapping, Sequence
from pathlib import Path

import pytest

from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient
from etsy_listings.core.clients.etsy.listings import EtsyListingClient
from etsy_listings.core.clients.etsy.models import ShopSection
from etsy_listings.core.clients.etsy.tokens import EtsyAuthError, EtsyRefreshBusyError
from etsy_listings.core.config.secrets import MissingCredentialError
from etsy_listings.server.api import etsystate


class Counting(FakeEtsyListingClient):
    def __init__(self, states: dict[int, str]) -> None:
        super().__init__()
        for listing_id, state in states.items():
            self.seed_listing(listing_id, state=state)
        self.calls = 0

    def listing_states(self, listing_ids: Sequence[int]) -> dict[int, str]:
        self.calls += 1
        return super().listing_states(listing_ids)


@pytest.fixture(autouse=True)
def _clean() -> None:
    etsystate.forget()


ROOT = Path("/workspace")


def live(client: EtsyListingClient, listing_ids: list[int], at: float) -> set[int]:
    """Which of ``listing_ids`` the memo reports live at ``at``, asking ``client``."""
    return etsystate.live_listing_ids(
        ROOT, listing_ids, client_for=lambda _root: client, now=lambda: at
    )


def test_asks_once_and_answers_the_rest_from_the_memo() -> None:
    fake = Counting({111: "active", 222: "draft"})

    first = live(fake, [111, 222], at=0.0)
    second = live(fake, [111, 222], at=1.0)

    assert first == second == {111}
    assert fake.calls == 1


def test_re_asks_once_the_memo_has_expired() -> None:
    """A listing published in another tab is badged `deployed` for at most
    this long, which is the whole cost of the memo."""
    fake = Counting({111: "draft"})

    assert live(fake, [111], at=0.0) == set()
    fake.seed_listing(111, state="active")
    later = etsystate.TTL_SECONDS + 1

    assert live(fake, [111], at=later) == {111}
    assert fake.calls == 2


def test_only_the_ids_it_has_no_answer_for_are_fetched() -> None:
    asked: list[list[int]] = []

    class Recording(Counting):
        def listing_states(self, listing_ids: Sequence[int]) -> dict[int, str]:
            asked.append(list(listing_ids))
            return super().listing_states(listing_ids)

    fake = Recording({111: "active", 222: "active"})

    live(fake, [111], at=0.0)
    live(fake, [111, 222], at=1.0)

    assert asked == [[111], [222]]


def test_an_id_etsy_never_answered_for_is_remembered_as_not_live() -> None:
    """A listing deleted on Etsy must not re-ask every time the table is
    drawn -- "no answer" is an answer worth keeping for the TTL."""
    fake = Counting({})

    assert live(fake, [999], at=0.0) == set()
    assert live(fake, [999], at=1.0) == set()
    assert fake.calls == 1


def test_no_ids_asks_nothing() -> None:
    fake = Counting({})

    assert live(fake, [], at=0.0) == set()
    assert fake.calls == 0


@pytest.mark.parametrize(
    "failure",
    [
        MissingCredentialError("ETSY_KEYSTRING", ROOT / ".env", "read Etsy", "Run `auth etsy`."),
        EtsyAuthError("No Etsy tokens."),
        EtsyRefreshBusyError("Refresh still running. Try again shortly."),
    ],
    ids=["no-credentials", "signed-out", "refresh-busy"],
)
def test_an_etsy_read_failure_is_silence_not_a_500(failure: Exception) -> None:
    """A workspace with no Etsy credentials is an ordinary state well short
    of Phase 3: the listings page must still open, with every listing
    reported as not-live."""

    class Failing(FakeEtsyListingClient):
        def listing_states(self, listing_ids: Sequence[int]) -> dict[int, str]:
            raise failure

    assert live(Failing(), [111], at=0.0) == set()


class Deferred:
    """A `Background` that keeps the refresh until the test runs it."""

    def __init__(self) -> None:
        self.pending: list[Callable[[], None]] = []

    def __call__(self, work: Callable[[], None]) -> None:
        self.pending.append(work)

    def run(self) -> None:
        work, self.pending = self.pending, []
        for item in work:
            item()


def drawn(
    client: EtsyListingClient, listing_ids: list[int], at: float, background: Deferred
) -> dict[int, str | None]:
    """What the listings table draws at ``at`` (``stale_ok``)."""
    return etsystate.etsy_states(
        ROOT,
        listing_ids,
        client_for=lambda _root: client,
        now=lambda: at,
        stale_ok=True,
        background=background,
    )


class TestTheTableDoesNotWaitForARefresh:
    def test_an_expired_answer_is_drawn_and_refreshed_behind_the_read(self) -> None:
        fake = Counting({111: "draft"})
        later = Deferred()
        drawn(fake, [111], at=0.0, background=later)
        fake.seed_listing(111, state="active")

        expired = etsystate.TTL_SECONDS + 1
        assert drawn(fake, [111], at=expired, background=later) == {111: "draft"}
        assert fake.calls == 1

        later.run()
        assert fake.calls == 2
        assert drawn(fake, [111], at=expired + 1, background=later) == {111: "active"}

    def test_one_refresh_however_often_the_table_is_polled(self) -> None:
        fake = Counting({111: "draft"})
        later = Deferred()
        drawn(fake, [111], at=0.0, background=later)

        for tick in range(3):
            drawn(fake, [111], at=etsystate.TTL_SECONDS + tick, background=later)

        assert len(later.pending) == 1

    def test_an_hours_old_answer_is_drawn_and_refreshed_behind_the_read(self) -> None:
        """The table polls, so the refreshed badge follows within a poll."""
        fake = Counting({111: "draft"})
        later = Deferred()
        drawn(fake, [111], at=0.0, background=later)
        fake.seed_listing(111, state="active")

        assert drawn(fake, [111], at=3600.0, background=later) == {111: "draft"}
        later.run()
        assert drawn(fake, [111], at=3601.0, background=later) == {111: "active"}

    def test_one_stale_read_refreshes_every_expired_answer_in_one_request(self) -> None:
        asked: list[list[int]] = []

        class Recording(Counting):
            def listing_states(self, listing_ids: Sequence[int]) -> dict[int, str]:
                asked.append(list(listing_ids))
                return super().listing_states(listing_ids)

        fake = Recording({111: "draft", 222: "active", 333: "draft"})
        later = Deferred()
        drawn(fake, [111, 222, 333], at=0.0, background=later)
        expired = etsystate.TTL_SECONDS + 1

        for listing_id in (111, 222, 333):
            drawn(fake, [listing_id], at=expired, background=later)
        later.run()

        assert asked == [[111, 222, 333], [111, 222, 333]]
        assert fake.calls == 2

    def test_a_new_id_is_fetched_now_with_the_stale_ones_in_the_same_request(self) -> None:
        asked: list[list[int]] = []

        class Recording(Counting):
            def listing_states(self, listing_ids: Sequence[int]) -> dict[int, str]:
                asked.append(list(listing_ids))
                return super().listing_states(listing_ids)

        fake = Recording({111: "draft", 222: "active"})
        later = Deferred()
        drawn(fake, [111], at=0.0, background=later)

        drawn(fake, [111, 222], at=etsystate.TTL_SECONDS + 1, background=later)

        assert asked == [[111], [111, 222]]
        assert later.pending == []

    def test_a_failed_refresh_keeps_the_answer_it_was_refreshing(self) -> None:
        fake = Counting({111: "active"})
        later = Deferred()
        drawn(fake, [111], at=0.0, background=later)

        class Failing(FakeEtsyListingClient):
            def listing_states(self, listing_ids: Sequence[int]) -> dict[int, str]:
                raise EtsyRefreshBusyError("Refresh still running. Try again shortly.")

        expired = etsystate.TTL_SECONDS + 1
        drawn(Failing(), [111], at=expired, background=later)
        later.run()

        assert drawn(fake, [111], at=expired + 1, background=later) == {111: "active"}

    def test_a_caller_that_decides_still_waits_once_the_ttl_has_passed(self) -> None:
        """The published-deletion refusal must not act on a ten-minute-old
        "draft"."""
        fake = Counting({111: "draft"})
        drawn(fake, [111], at=0.0, background=Deferred())
        fake.seed_listing(111, state="active")

        assert live(fake, [111], at=etsystate.TTL_SECONDS + 1) == {111}


class Remembering:
    """A `StateStore` held in memory: what an earlier process left in ``cache.db``."""

    def __init__(self, states: dict[int, str | None] | None = None) -> None:
        self.states: dict[int, str | None] = dict(states or {})

    def load(self, listing_ids: Iterable[int]) -> dict[int, str | None]:
        return {i: self.states[i] for i in listing_ids if i in self.states}

    def save(self, states: Mapping[int, str | None]) -> None:
        self.states.update(states)


class TestStatesOutliveTheProcess:
    def test_a_fresh_process_draws_the_kept_state_and_refreshes_behind(self) -> None:
        fake = Counting({111: "active"})
        later = Deferred()
        store = Remembering({111: "draft"})

        found = etsystate.etsy_states(
            ROOT,
            [111],
            client_for=lambda _root: fake,
            now=lambda: 0.0,
            stale_ok=True,
            background=later,
            store=store,
        )

        assert found == {111: "draft"}
        assert fake.calls == 0
        later.run()
        assert store.states == {111: "active"}

    def test_a_caller_that_decides_never_reads_the_kept_state(self) -> None:
        fake = Counting({111: "active"})
        store = Remembering({111: "draft"})

        found = etsystate.etsy_states(
            ROOT, [111], client_for=lambda _root: fake, now=lambda: 0.0, store=store
        )

        assert found == {111: "active"}
        assert store.states == {111: "active"}

    def test_what_is_remembered_is_the_memo_and_then_the_kept_state(self) -> None:
        live(Counting({111: "active"}), [111], at=0.0)
        store = Remembering({111: "draft", 222: "expired"})

        found = etsystate.remembered_states(ROOT, [111, 222, 333], store)

        assert found == {111: "active", 222: "expired"}

    def test_a_failed_ask_keeps_nothing(self) -> None:
        class Failing(FakeEtsyListingClient):
            def listing_states(self, listing_ids: Sequence[int]) -> dict[int, str]:
                raise EtsyAuthError("No Etsy tokens.")

        store = Remembering()

        etsystate.etsy_states(
            ROOT, [111], client_for=lambda _root: Failing(), now=lambda: 0.0, store=store
        )

        assert store.states == {}

    def test_states_are_kept_in_the_workspace_cache_db(self, tmp_path: Path) -> None:
        store = etsystate.CachedStates(tmp_path / ".cache" / "cache.db")
        store.save({111: "active", 222: None})

        assert etsystate.CachedStates(tmp_path / ".cache" / "cache.db").load([111, 222, 333]) == {
            111: "active",
            222: None,
        }

    def test_an_unreadable_cache_db_is_empty(self, tmp_path: Path) -> None:
        (tmp_path / "cache.db").mkdir()
        store = etsystate.CachedStates(tmp_path / "cache.db")
        store.save({111: "active"})

        assert store.load([111]) == {}


class TestShopSections:
    def test_sections_are_asked_once_within_the_ttl_and_again_after(self) -> None:
        asked: list[float] = []

        def fetch() -> list[ShopSection]:
            asked.append(0)
            return [ShopSection(shop_section_id=1, title="Hiking")]

        for at in (0.0, 1.0, etsystate.SECTIONS_TTL_SECONDS + 1):
            assert (
                etsystate.shop_sections(ROOT, 5, fetch, now=lambda at=at: at)[0].title == "Hiking"
            )

        assert len(asked) == 2

    def test_forgetting_a_shops_sections_asks_again(self) -> None:
        asked: list[int] = []

        def fetch() -> list[ShopSection]:
            asked.append(0)
            return []

        etsystate.shop_sections(ROOT, 5, fetch, now=lambda: 0.0)
        etsystate.forget_sections(ROOT, 5)
        etsystate.shop_sections(ROOT, 5, fetch, now=lambda: 1.0)

        assert len(asked) == 2

    def test_another_workspace_or_shop_never_shares_them(self) -> None:
        asked: list[int] = []

        def fetch() -> list[ShopSection]:
            asked.append(0)
            return []

        etsystate.shop_sections(ROOT, 5, fetch, now=lambda: 0.0)
        etsystate.shop_sections(Path("/other"), 5, fetch, now=lambda: 0.0)
        etsystate.shop_sections(ROOT, 6, fetch, now=lambda: 0.0)

        assert len(asked) == 3


def test_every_stale_id_is_refreshed_even_past_one_batch() -> None:
    stale = list(range(1, 119))
    fake = Counting(dict.fromkeys(stale, "active"))
    etsystate.etsy_states(ROOT, stale, client_for=lambda _root: fake, now=lambda: 0.0)
    refreshes: list[Callable[[], None]] = []
    asked: list[list[int]] = []
    original = fake.listing_states

    def recording(listing_ids: Sequence[int]) -> dict[int, str]:
        asked.append(list(listing_ids))
        return original(listing_ids)

    fake.listing_states = recording  # type: ignore[method-assign]  # -- records each batch asked

    etsystate.etsy_states(
        ROOT,
        stale,
        client_for=lambda _root: fake,
        now=lambda: etsystate.TTL_SECONDS + 1,
        stale_ok=True,
        background=refreshes.append,
    )
    for refresh in refreshes:
        refresh()

    assert sorted(i for batch in asked for i in batch) == stale


class TestShopSectionRaces:
    def test_a_forget_while_sections_are_fetched_keeps_nothing_from_that_fetch(self) -> None:
        answers = iter([[ShopSection(shop_section_id=1, title="Old")], []])

        def fetch_then_forget() -> list[ShopSection]:
            answer = next(answers)
            etsystate.forget_sections(ROOT, 5)
            return answer

        etsystate.shop_sections(ROOT, 5, fetch_then_forget, now=lambda: 0.0)

        assert etsystate.shop_sections(ROOT, 5, list, now=lambda: 1.0) == []

    def test_the_ttl_runs_from_when_the_fetch_answered(self) -> None:
        clock = [0.0]
        asked: list[int] = []

        def slow_fetch() -> list[ShopSection]:
            asked.append(0)
            clock[0] = 100.0
            return []

        etsystate.shop_sections(ROOT, 5, slow_fetch, now=lambda: clock[0])
        clock[0] = etsystate.SECTIONS_TTL_SECONDS + 50
        etsystate.shop_sections(ROOT, 5, slow_fetch, now=lambda: clock[0])

        assert len(asked) == 1

    def test_callers_arriving_together_share_one_fetch(self) -> None:
        started, release = threading.Event(), threading.Event()
        asked: list[int] = []

        def slow_fetch() -> list[ShopSection]:
            asked.append(0)
            started.set()
            assert release.wait(10)
            return [ShopSection(shop_section_id=1, title="Hiking")]

        answers: list[list[ShopSection]] = []

        def read() -> None:
            answers.append(etsystate.shop_sections(ROOT, 5, slow_fetch, now=lambda: 0.0))

        threads = [threading.Thread(target=read) for _ in range(5)]
        threads[0].start()
        assert started.wait(10)
        for thread in threads[1:]:
            thread.start()
        release.set()
        for thread in threads:
            thread.join(10)

        assert len(answers) == 5
        assert len(asked) == 1
