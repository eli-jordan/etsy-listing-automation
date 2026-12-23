"""Timing the built app in a real browser: the speed check's rows and limits."""

from __future__ import annotations

import json
import os
import platform
import statistics
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from typing import Any, Literal

Unit = Literal["ms", "KB", "shift"]


def _amount(value: float, unit: Unit) -> str:
    return f"{value:.4f}" if unit == "shift" else f"{value:.1f}"


def _with_unit(value: float, unit: Unit) -> str:
    return _amount(value, unit) + ("" if unit == "shift" else f" {unit}")


@dataclass(frozen=True)
class Limit:
    """The most a row's median and its slowest run may be."""

    median: float | None = None
    slowest: float | None = None

    def named(self) -> list[tuple[Literal["median", "slowest"], float]]:
        both = (("median", self.median), ("slowest", self.slowest))
        return [(name, most) for name, most in both if most is not None]


@dataclass(frozen=True)
class Row:
    """One thing measured, run after run."""

    id: str
    what: str
    runs: list[float]
    link: str = "local"
    unit: Unit = "ms"
    limit: Limit = Limit()

    @property
    def median(self) -> float:
        return statistics.median(self.runs)

    @property
    def slowest(self) -> float:
        return max(self.runs)

    def over(self) -> list[str]:
        """Each limit it misses, in words."""
        return [
            f"{self.id} {self.what} ({self.link}): {name} "
            f"{_with_unit(getattr(self, name), self.unit)}, limit {_with_unit(most, self.unit)}"
            for name, most in self.limit.named()
            if getattr(self, name) > most
        ]

    def cells(self) -> list[str]:
        middle = slowest = "-"
        if len(self.runs) > 1:
            low, _, high = statistics.quantiles(self.runs, n=4, method="inclusive")
            middle = f"{_amount(low, self.unit)}-{_amount(high, self.unit)}"
            slowest = _amount(self.slowest, self.unit)
        limits = [f"{name} {_amount(most, self.unit)}" for name, most in self.limit.named()]
        median = _with_unit(self.median, self.unit)
        return [
            self.id, self.what, self.link, median, middle, slowest, ", ".join(limits) or "none"
        ]  # fmt: skip


@dataclass
class SpeedReport:
    rows: list[Row] = field(default_factory=list)

    def record(self, *rows: Row) -> None:
        """Keeps every row, then fails when any is over its limit."""
        self.rows.extend(rows)
        over = [miss for row in rows for miss in row.over()]
        if over:
            raise AssertionError("\n".join(over))

    def table(self) -> str:
        """The rows as a Markdown table, for a pull request or the record."""
        head = ["Id", "What", "Link", "Median", "Middle half", "Slowest", "Limit"]
        lines = [head, ["---"] * len(head), *(row.cells() for row in self.rows)]
        return "\n".join(f"| {' | '.join(cells)} |" for cells in lines)

    def as_json(self, *, browser: str) -> str:
        record: dict[str, Any] = {
            "at": datetime.now(UTC).isoformat(timespec="seconds"),
            "machine": f"{platform.platform()}, {platform.processor()}, {os.cpu_count()} threads",
            "browser": browser,
            "rows": [
                asdict(row) | {"median": row.median, "slowest": row.slowest} for row in self.rows
            ],
        }
        return json.dumps(record, indent=2)
