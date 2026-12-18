import threading
from contextvars import ContextVar

from etsy_listings.core.parallel import map_concurrently

_REQUEST: ContextVar[str] = ContextVar("request", default="none")


def test_answers_keep_the_order_of_the_items() -> None:
    assert map_concurrently(lambda n: n * n, range(20), name="test") == [n * n for n in range(20)]


def test_each_call_sees_the_callers_context() -> None:
    _REQUEST.set("request-1")

    assert map_concurrently(lambda _: _REQUEST.get(), [1, 2, 3], name="test") == ["request-1"] * 3


def test_one_item_runs_on_the_callers_thread() -> None:
    assert map_concurrently(lambda _: threading.current_thread(), [1], name="test") == [
        threading.current_thread()
    ]
