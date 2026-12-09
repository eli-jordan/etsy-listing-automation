"""``settings.yaml``: the workspace's tunable settings, today only the market
scoring weights (features/market-seo-20260924/spec.md, *Scoring*; implementation plan, PR 3).

A missing file or key falls back to the spec's defaults. Anything present
but wrong fails naming the file and the key.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.config import MarketWeights
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.settings import Settings, SettingsProblem
from etsy_listings.core.workspace.workspace import Workspace

SPEC_DEFAULTS = {
    "reviews": 30,
    "favourites_per_day": 30,
    "search_rank": 20,
    "views_per_day": 10,
    "shop_sales": 5,
    "shop_rating": 5,
}


def _write(workspace: Workspace, text: str) -> Path:
    path = workspace.root / "settings.yaml"
    path.write_text(text, encoding="utf-8")
    return path


def _weights(workspace: Workspace) -> dict[str, float]:
    return workspace.capture_settings().market_seo.weights.model_dump()


def test_the_file_sits_next_to_shop_yaml(workspace: Workspace) -> None:
    assert workspace.settings_file() == workspace.root / "settings.yaml"


def test_a_missing_file_gives_the_spec_defaults(workspace: Workspace) -> None:
    assert not workspace.settings_file().exists()
    assert _weights(workspace) == SPEC_DEFAULTS
    assert workspace.capture_settings().market_seo.weights == MarketWeights()


@pytest.mark.parametrize(
    "text",
    ["", "# nothing tuned yet\n", "market_seo:\n", "market_seo:\n  weights:\n"],
    ids=["empty", "comment-only", "empty-section", "empty-weights"],
)
def test_an_empty_file_or_section_gives_the_spec_defaults(workspace: Workspace, text: str) -> None:
    _write(workspace, text)
    assert _weights(workspace) == SPEC_DEFAULTS


def test_a_partial_weights_block_keeps_the_defaults_for_missing_keys(
    workspace: Workspace,
) -> None:
    _write(workspace, "market_seo:\n  weights:\n    reviews: 50\n    shop_rating: 0\n")
    assert _weights(workspace) == SPEC_DEFAULTS | {"reviews": 50, "shop_rating": 0}


def test_the_spec_example_loads_as_written(workspace: Workspace) -> None:
    _write(
        workspace,
        """market_seo:
  weights:
    reviews: 30
    favourites_per_day: 30
    search_rank: 20
    views_per_day: 10
    shop_sales: 5
    shop_rating: 5
""",
    )
    assert _weights(workspace) == SPEC_DEFAULTS


def test_edits_are_read_on_the_next_load(workspace: Workspace) -> None:
    """Read when asked, not at discovery: a seller tuning weights with the
    UI running sees the next research use them, and a broken file breaks
    only what reads it."""
    assert _weights(workspace)["reviews"] == 30
    _write(workspace, "market_seo:\n  weights:\n    reviews: 12.5\n")
    assert _weights(workspace)["reviews"] == 12.5


@pytest.mark.parametrize(
    ("text", "key", "message"),
    [
        ("market_seo:\n  weights:\n    reviews: -1\n", "market_seo.weights.reviews", "greater"),
        ("market_seo:\n  weights:\n    reviews: lots\n", "market_seo.weights.reviews", "number"),
        (
            "market_seo:\n  weights:\n    review: 30\n",
            "market_seo.weights.review",
            "not permitted",
        ),
        ("market-seo:\n  weights: {}\n", "market-seo", "not permitted"),
        ("market_seo:\n  weight: {}\n", "market_seo.weight", "not permitted"),
        ("market_seo:\n  weights: [30, 30]\n", "market_seo.weights", "dictionary"),
        (
            "market_seo:\n  weights:\n"
            "    reviews: 0\n    favourites_per_day: 0\n    search_rank: 0\n"
            "    views_per_day: 0\n    shop_sales: 0\n    shop_rating: 0\n",
            "market_seo.weights",
            "at least one market_seo weight must be above zero",
        ),
        *[
            (f'notifications:\n  rollup_time: "{time}"\n', "notifications.rollup_time", "24-hour")
            for time in ("24:00", "7:30", "10:60", "ten")
        ],
    ],
    ids=[
        "negative",
        "not-a-number",
        "unknown-weight",
        "unknown-section",
        "unknown-market-seo-key",
        "weights-not-a-mapping",
        "all-zero",
        "rollup-hour-24",
        "rollup-one-digit-hour",
        "rollup-minute-60",
        "rollup-not-a-time",
    ],
)
def test_an_invalid_value_names_the_file_and_the_key(
    workspace: Workspace, text: str, key: str, message: str
) -> None:
    path = _write(workspace, text)

    with pytest.raises(ConfigLoadError) as caught:
        workspace.capture_settings()

    assert str(path) in str(caught.value)
    assert f"{key}:" in str(caught.value)
    assert message in str(caught.value)


@pytest.mark.parametrize(
    "text",
    ["market_seo: [\n", "- just\n- a list\n", "42\n"],
    ids=["bad-yaml", "a-list", "a-scalar"],
)
def test_a_file_that_is_not_a_mapping_names_the_file(workspace: Workspace, text: str) -> None:
    path = _write(workspace, text)

    with pytest.raises(ConfigLoadError) as caught:
        workspace.capture_settings()

    assert str(path) in str(caught.value)


class TestBatchAi:
    """``batch_ai.concurrency``: how many batch rows draft at once, across
    every batch (spec, *Batch AI queue*; ADR-0048), from 1 to 8 (Admin plan,
    *Settings*: the Admin page's slider covers the whole range)."""

    def test_the_default_is_one_at_a_time(self, workspace: Workspace) -> None:
        assert workspace.capture_settings().batch_ai.concurrency == 1

    @pytest.mark.parametrize("text", ["batch_ai:\n", "market_seo:\n  weights:\n"])
    def test_an_empty_section_is_the_default(self, workspace: Workspace, text: str) -> None:
        _write(workspace, text)
        assert workspace.capture_settings().batch_ai.concurrency == 1

    def test_the_limit_is_read_from_the_file(self, workspace: Workspace) -> None:
        _write(workspace, "batch_ai:\n  concurrency: 3\n")
        assert workspace.capture_settings().batch_ai.concurrency == 3

    def test_eight_is_the_highest_limit(self, workspace: Workspace) -> None:
        _write(workspace, "batch_ai:\n  concurrency: 8\n")
        assert workspace.capture_settings().batch_ai.concurrency == 8

    @pytest.mark.parametrize(
        ("text", "key"),
        [
            ("batch_ai:\n  concurrency: 0\n", "batch_ai.concurrency"),
            ("batch_ai:\n  concurrency: 9\n", "batch_ai.concurrency"),
            ("batch_ai:\n  concurrency: 2.5\n", "batch_ai.concurrency"),
            ("batch_ai:\n  concurency: 2\n", "batch_ai.concurency"),
        ],
        ids=["zero", "above-eight", "fractional", "misspelt"],
    )
    def test_an_invalid_limit_names_the_key(
        self, workspace: Workspace, text: str, key: str
    ) -> None:
        _write(workspace, text)

        with pytest.raises(ConfigLoadError) as caught:
            workspace.capture_settings()

        assert f"{key}:" in str(caught.value)


def test_ai_defaults_and_ordered_preferences(workspace: Workspace) -> None:
    assert [(p.name, p.model) for p in workspace.capture_settings().ai.providers] == [
        ("codex", "gpt-6.2-sol"),
        ("claudeAgent", "claude-opus-5-5"),
        ("cursor", "grok-4.7"),
    ]
    _write(
        workspace,
        "ai:\n  providers:\n    - name: claudeAgent\n      model: claude-haiku-5-5\n"
        "      options: {effort: low}\n    - name: codex\n      model: gpt-6-luna\n",
    )
    providers = workspace.capture_settings().ai.providers
    assert [(p.name, p.enabled, p.model, p.options) for p in providers] == [
        ("claudeAgent", True, "claude-haiku-5-5", {"effort": "low"}),
        ("codex", True, "gpt-6-luna", {}),
    ]


def test_provider_cli_entries_load_as_their_t3_entries(workspace: Workspace) -> None:
    _write(
        workspace,
        "ai:\n  providers:\n    - name: grok\n      model: retired-model\n"
        "      effort: retired-effort\n    - name: codex\n      enabled: false\n"
        "    - name: claude\n      effort: high\n",
    )
    providers = workspace.capture_settings().ai.providers
    assert [(p.name, p.enabled, p.model, p.options) for p in providers] == [
        ("cursor", True, "retired-model", {"reasoningEffort": "retired-effort"}),
        ("codex", False, "gpt-6.2-sol", {}),
        ("claudeAgent", True, "claude-opus-5-5", {"effort": "high"}),
    ]


@pytest.mark.parametrize(
    ("yaml", "key"),
    [
        ("providers: []", "ai.providers"),
        ("providers: [{name: codex, enabled: false}]", "ai.providers"),
        ("providers: [{name: codex}, {name: codex}]", "ai.providers"),
        ("providers: [{name: unknown}]", "ai.providers.0.model"),
        ("providers: [{name: '', model: m}]", "ai.providers.0.name"),
        ("providers: [{name: codex, tier: fast}]", "ai.providers.0.tier"),
        ("provider: []", "ai.provider"),
    ],
)
def test_ai_refusals_name_file_and_dotted_key(workspace: Workspace, yaml: str, key: str) -> None:
    path = _write(workspace, "ai:\n  " + yaml + "\n")
    with pytest.raises(ConfigLoadError) as caught:
        workspace.capture_settings()
    assert str(path) in str(caught.value)
    assert key + ":" in str(caught.value)


class TestAiTimeLimits:
    """``ai.step_limit_minutes`` and ``ai.run_limit_minutes`` (ADR-0057)."""

    def test_the_defaults_are_five_and_twenty_minutes(self, workspace: Workspace) -> None:
        ai = workspace.capture_settings().ai
        assert (ai.step_limit_minutes, ai.run_limit_minutes) == (5, 20)

    @pytest.mark.parametrize(
        ("step", "run"),
        [(1, 5), (15, 60), (1, 60)],
    )
    def test_both_range_boundaries_load(self, workspace: Workspace, step: int, run: int) -> None:
        _write(
            workspace,
            "ai:\n  providers: [{name: codex}]\n"
            f"  step_limit_minutes: {step}\n  run_limit_minutes: {run}\n",
        )
        ai = workspace.capture_settings().ai
        assert (ai.step_limit_minutes, ai.run_limit_minutes) == (step, run)

    def test_three_providers_at_fifteen_minutes_fit_at_forty_five(
        self, workspace: Workspace
    ) -> None:
        _write(workspace, "ai:\n  step_limit_minutes: 15\n  run_limit_minutes: 45\n")
        assert workspace.capture_settings().ai.run_limit_minutes == 45

    def test_disabled_providers_do_not_count_towards_the_floor(self, workspace: Workspace) -> None:
        _write(
            workspace,
            "ai:\n  providers: [{name: codex}, {name: claude, enabled: false}]\n"
            "  step_limit_minutes: 10\n  run_limit_minutes: 10\n",
        )
        assert workspace.capture_settings().ai.run_limit_minutes == 10

    @pytest.mark.parametrize(
        ("yaml", "key"),
        [
            ("step_limit_minutes: 0", "ai.step_limit_minutes"),
            ("step_limit_minutes: 16", "ai.step_limit_minutes"),
            ("step_limit_minutes: 2.5", "ai.step_limit_minutes"),
            ("run_limit_minutes: 4", "ai.run_limit_minutes"),
            ("run_limit_minutes: 61", "ai.run_limit_minutes"),
            ("run_limit_minutes: 20.5", "ai.run_limit_minutes"),
            # The default chain is three providers: 3 x 10 > 20.
            ("step_limit_minutes: 10", "ai.run_limit_minutes"),
            ("step_limit_minutes: 7\n  run_limit_minutes: 20", "ai.run_limit_minutes"),
        ],
    )
    def test_out_of_range_or_below_the_floor_refuses_to_load(
        self, workspace: Workspace, yaml: str, key: str
    ) -> None:
        path = _write(workspace, "ai:\n  " + yaml + "\n")
        with pytest.raises(ConfigLoadError) as caught:
            workspace.capture_settings()
        assert str(path) in str(caught.value)
        assert key + ":" in str(caught.value)

    def test_a_bad_step_limit_is_one_error_not_a_second_on_the_run_limit(
        self, workspace: Workspace
    ) -> None:
        _write(workspace, "ai:\n  step_limit_minutes: 16\n  run_limit_minutes: 10\n")
        with pytest.raises(ConfigLoadError) as caught:
            workspace.capture_settings()
        assert "ai.step_limit_minutes:" in str(caught.value)
        assert "ai.run_limit_minutes" not in str(caught.value)

    def test_the_floor_refusal_says_what_the_run_limit_must_reach(
        self, workspace: Workspace
    ) -> None:
        _write(workspace, "ai:\n  step_limit_minutes: 10\n  run_limit_minutes: 20\n")
        with pytest.raises(ConfigLoadError) as caught:
            workspace.capture_settings()
        assert "at least 30" in str(caught.value)


BROKEN_FILES = [b"batch_ai: {concurency: 2}\n", b"batch_ai: [unclosed", b"\xff\xfe not utf-8"]


class TestABrokenFileMeansWhatTheReadSaysItMeans:
    """``settings.yaml`` broken every way a hand edit breaks it, through the
    three reads a caller chooses between by intent."""

    @pytest.fixture(params=BROKEN_FILES)
    def broken(self, workspace: Workspace, request: pytest.FixtureRequest) -> Path:
        path = workspace.settings_file()
        path.write_bytes(request.param)
        return path

    def test_capturing_it_for_a_run_raises(self, workspace: Workspace, broken: Path) -> None:
        with pytest.raises(ConfigLoadError) as caught:
            workspace.capture_settings()

        assert str(broken) in str(caught.value)

    def test_a_read_that_reports_gets_the_problem(self, workspace: Workspace, broken: Path) -> None:
        problem = workspace.settings_or_problem()

        assert isinstance(problem, SettingsProblem)
        assert str(broken) in problem.message

    def test_a_follow_up_that_may_skip_gets_nothing_and_it_is_logged(
        self, workspace: Workspace, broken: Path, caplog: pytest.LogCaptureFixture
    ) -> None:
        assert workspace.settings_if_readable(skipping="covering a template") is None

        assert "skipped covering a template" in caplog.text
        assert str(broken) in caplog.text


def test_with_no_broken_file_every_read_answers_the_settings(workspace: Workspace) -> None:
    assert workspace.capture_settings() == Settings()
    assert workspace.settings_or_problem() == Settings()
    assert workspace.settings_if_readable(skipping="anything") == Settings()
