"""Independent calls run on a few threads, each in a copy of the caller's context so the
caller's telemetry span stays the parent of theirs."""

from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from contextvars import copy_context

MAX_WORKERS = 8


def map_concurrently[T, R](
    call: Callable[[T], R], items: Iterable[T], *, name: str, max_workers: int = MAX_WORKERS
) -> list[R]:
    """``[call(item) for item in items]``, in order, on up to ``max_workers`` threads."""
    todo = list(items)
    if len(todo) <= 1:
        return [call(item) for item in todo]
    workers = min(max_workers, len(todo))
    with ThreadPoolExecutor(max_workers=workers, thread_name_prefix=name) as pool:
        futures = [pool.submit(copy_context().run, call, item) for item in todo]
        return [future.result() for future in futures]
