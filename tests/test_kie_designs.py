"""The custom-order-design skill's ``kie_designs.py``: generations through Kie.ai, counted in
the run's ledger and refused past the run's budget."""

from __future__ import annotations

import importlib.util
import json
import sys
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
from PIL import Image

SCRIPT = Path(__file__).parents[1] / ".claude/skills/custom-order-design/kie_designs.py"
MAGENTA = (255, 0, 255)


@pytest.fixture(scope="module")
def designs() -> ModuleType:
    spec = importlib.util.spec_from_file_location("kie_designs", SCRIPT)
    assert spec
    assert spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules["kie_designs"] = module
    spec.loader.exec_module(module)
    return module


@dataclass
class FakeKie:
    """Stands in for Kie.ai: records each task and saves a design on magenta."""

    tasks: list[dict[str, Any]] = field(default_factory=list)
    fail_with: Exception | None = None

    def generate(
        self,
        urls: list[str],
        brief: Path,
        output: Path,
        _key: str,
        ratio: str,
        *,
        model: Any,
    ) -> None:
        if self.fail_with:
            raise self.fail_with
        prompt = brief.read_text(encoding="utf-8")
        task = {"urls": urls, "prompt": prompt, "ratio": ratio, "model": model.slug}
        self.tasks.append({**task, "field": model.image_field, "format": model.output_format})
        output.parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGB", (1856, 2304), MAGENTA).save(output)


@pytest.fixture
def kie(designs: ModuleType, monkeypatch: pytest.MonkeyPatch) -> FakeKie:
    fake = FakeKie()
    monkeypatch.setattr(designs.kie, "generate", fake.generate)
    monkeypatch.setattr(designs.kie, "upload", lambda path, _key: f"https://kie/{path.name}")
    monkeypatch.setattr(designs.kie, "api_key", lambda: "secret-key")
    return fake


def run_folder(tmp_path: Path, **budget: Any) -> Path:
    run = tmp_path / ".state" / "orders" / "3301" / "runs" / "3301-1"
    run.mkdir(parents=True)
    defaults = {
        "max_generations": 6,
        "max_spend": 1.0,
        "max_versions": 6,
        "allowed_models": ["nano-banana-2.1", "gpt-image-2"],
    }
    (run / "budget.json").write_text(json.dumps({**defaults, **budget}), encoding="utf-8")
    return run


@pytest.fixture
def photo(tmp_path: Path) -> Path:
    path = tmp_path / "crop.png"
    Image.new("RGB", (64, 64), (120, 90, 60)).save(path)
    return path


def make(designs: ModuleType, run: Path, photo: Path, model: str = "nano-banana-2.1") -> Any:
    prompt = designs.generate_prompt("A woodcut badge of the dog.", text="REX")
    return designs.generate(run, model, prompt, [photo], run / "out" / f"{model}.png")


def ledger_lines(run: Path) -> list[dict[str, Any]]:
    text = (run / "ledger.jsonl").read_text(encoding="utf-8")
    return [json.loads(line) for line in text.splitlines()]


def test_a_generation_saves_the_design_and_counts_it_in_the_ledger(
    designs: ModuleType, kie: FakeKie, tmp_path: Path, photo: Path
) -> None:
    run = run_folder(tmp_path)

    make(designs, run, photo, "gpt-image-2")

    assert (run / "out" / "gpt-image-2.png").is_file()
    assert kie.tasks[0]["model"] == "gpt-image-2-image-to-image"
    assert kie.tasks[0]["field"] == "input_urls"
    assert kie.tasks[0]["format"] is None  # Kie's GPT Image 2 task has no output_format
    assert kie.tasks[0]["urls"] == ["https://kie/crop.png"]
    assert designs.Ledger(run).totals() == designs.Totals(generations=1, spend=0.05)


def test_the_ledger_refuses_past_max_generations(
    designs: ModuleType, kie: FakeKie, tmp_path: Path, photo: Path
) -> None:
    run = run_folder(tmp_path, max_generations=2)
    make(designs, run, photo)
    make(designs, run, photo)

    with pytest.raises(designs.BudgetError, match="2 generations"):
        make(designs, run, photo)

    assert len(kie.tasks) == 2
    assert designs.Ledger(run).totals().generations == 2


def test_the_ledger_refuses_past_max_spend(
    designs: ModuleType, kie: FakeKie, tmp_path: Path, photo: Path
) -> None:
    run = run_folder(tmp_path, max_spend=0.07)
    make(designs, run, photo, "gpt-image-2")

    with pytest.raises(designs.BudgetError, match=r"\$0\.07"):
        make(designs, run, photo, "nano-banana-2.1")

    assert len(kie.tasks) == 1
    assert designs.Ledger(run).totals().spend == pytest.approx(0.05)


def test_a_generation_costs_what_the_app_priced_it_at_in_the_budget(
    designs: ModuleType, kie: FakeKie, tmp_path: Path, photo: Path
) -> None:
    run = run_folder(tmp_path, model_costs={"nano-banana-2.1": 0.04})

    make(designs, run, photo)

    assert designs.Ledger(run).totals().spend == pytest.approx(0.04)
    assert ledger_lines(run)[0]["cost"] == pytest.approx(0.04)


def test_a_budget_without_a_price_falls_back_to_the_helper_s_own(
    designs: ModuleType, kie: FakeKie, tmp_path: Path, photo: Path
) -> None:
    run = run_folder(tmp_path, model_costs={"nano-banana-2.1": 0.04})

    make(designs, run, photo, "gpt-image-2")

    assert designs.Ledger(run).totals().spend == pytest.approx(0.05)


def test_a_model_the_listing_does_not_allow_is_refused_before_spending(
    designs: ModuleType, kie: FakeKie, tmp_path: Path, photo: Path
) -> None:
    run = run_folder(tmp_path, allowed_models=["nano-banana-2.1"])

    with pytest.raises(designs.BudgetError, match="gpt-image-2"):
        make(designs, run, photo, "gpt-image-2")

    assert kie.tasks == []
    assert not (run / "ledger.jsonl").exists()


def test_a_failed_generation_costs_nothing(
    designs: ModuleType, kie: FakeKie, tmp_path: Path, photo: Path
) -> None:
    run = run_folder(tmp_path, max_generations=1)
    kie.fail_with = designs.kie.KieError("task t1: content policy")

    with pytest.raises(designs.kie.KieError):
        make(designs, run, photo)

    assert designs.Ledger(run).totals() == designs.Totals(generations=0, spend=0.0)
    kie.fail_with = None
    make(designs, run, photo)
    assert [line["state"] for line in ledger_lines(run)] == ["reserved", "failed", "reserved"]


def test_a_rerun_that_collects_a_timed_out_task_counts_it_once(
    designs: ModuleType, kie: FakeKie, tmp_path: Path, photo: Path
) -> None:
    run = run_folder(tmp_path, max_generations=1)
    kie.fail_with = designs.kie.TransientError("task t1 unfinished; rerun to collect it")

    with pytest.raises(designs.kie.TransientError):
        make(designs, run, photo)

    assert designs.Ledger(run).totals().generations == 1
    kie.fail_with = None
    make(designs, run, photo)
    assert [line["state"] for line in ledger_lines(run)] == ["reserved"]
    assert not (run / "out" / "nano-banana-2.1.entry").exists()


def test_a_timed_out_task_with_another_prompt_stays_counted_beside_the_new_one(
    designs: ModuleType, kie: FakeKie, tmp_path: Path, photo: Path
) -> None:
    run = run_folder(tmp_path)
    kie.fail_with = designs.kie.TransientError("task t1 unfinished; rerun to collect it")
    with pytest.raises(designs.kie.TransientError):
        make(designs, run, photo)
    kie.fail_with = None

    prompt = designs.generate_prompt("A metal poster of the dog.", text="REX")
    output = run / "out" / "nano-banana-2.1.png"
    designs.generate(run, "nano-banana-2.1", prompt, [photo], output)

    assert designs.Ledger(run).totals().generations == 2


def test_a_kittl_generation_is_counted_against_the_same_budget(
    designs: ModuleType, tmp_path: Path
) -> None:
    run = run_folder(tmp_path, max_generations=1)
    entry = designs.Ledger(run).reserve("nano-banana-2.1", provider="kittl")

    with pytest.raises(designs.BudgetError):
        designs.Ledger(run).reserve("gpt-image-2", provider="kittl")

    designs.Ledger(run).refund(entry)
    assert designs.Ledger(run).totals().generations == 0


NOW = "2026-12-03T12:00:00+00:00"


Order = Callable[..., dict[str, Any]]


@pytest.fixture
def order(
    designs: ModuleType, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> Order:
    """``kie_designs.py order RUN`` at NOW, with Kittl's monthly balance as the skill passes it
    and Kie's credits read as 1840."""
    monkeypatch.setattr(designs, "now", lambda: designs.datetime.fromisoformat(NOW))
    monkeypatch.setattr(designs, "kie_credits", lambda: 1840.0)

    def ordered(run: Path, *balance: str) -> dict[str, Any]:
        capsys.readouterr()
        designs.main(["order", str(run), *balance])
        answer: dict[str, Any] = json.loads(capsys.readouterr().out)
        return answer

    return ordered


def kittl(remaining: int, expires: str) -> tuple[str, ...]:
    return ("--kittl-monthly-remaining", str(remaining), "--kittl-monthly-expires", expires)


@pytest.mark.parametrize(
    ("remaining", "expires", "providers"),
    [
        # The real balance read on 2026-12-03: 5500 over 9 days (8 and a part) is 611 a day.
        (5500, "2026-12-11T14:42:28.000Z", ["kittl", "kie"]),
        (49, "2026-12-08T12:00:00.000Z", ["kie", "kittl"]),  # 9.8 a day over 5 days
        (50, "2026-12-08T12:00:00.000Z", ["kittl", "kie"]),  # exactly 10 a day keeps Kittl
        (55, "2026-12-08T13:00:00.000Z", ["kie", "kittl"]),  # a part day counts: 55 / 6 days
        (5, "2026-12-03T14:00:00.000Z", ["kie", "kittl"]),  # two hours left count as a day
    ],
)
def test_kittl_goes_after_kie_when_its_credits_a_day_fall_below_the_reserve(
    order: Order,
    tmp_path: Path,
    remaining: int,
    expires: str,
    providers: list[str],
) -> None:
    run = run_folder(tmp_path, providers=["kittl", "kie"], kittl_reserve_per_day=10)

    answer = order(run, *kittl(remaining, expires))

    assert answer["providers"] == providers
    assert answer["reserve_per_day"] == 10
    assert "a day" in answer["reason"]


def test_kittl_s_balance_reads_as_its_credits_a_day(
    order: Order,
    tmp_path: Path,
) -> None:
    run = run_folder(tmp_path, providers=["kittl", "kie"], kittl_reserve_per_day=10)

    answer = order(run, *kittl(55, "2026-12-08T13:00:00.000Z"))

    assert answer["kittl_per_day"] == 9.2
    assert answer["reason"].startswith("Kittl has 55 monthly credits for 6 days, 9.2 a day")


@pytest.mark.parametrize(
    "balance",
    [(), kittl(5500, "2026-12-03T11:00:00.000Z")],
    ids=["unread", "expired"],
)
def test_kie_goes_first_without_a_current_kittl_balance(
    order: Order,
    tmp_path: Path,
    balance: tuple[str, ...],
) -> None:
    run = run_folder(tmp_path, providers=["kittl", "kie"], kittl_reserve_per_day=10)

    answer = order(run, *balance)

    assert answer["providers"] == ["kie", "kittl"]
    assert "Kie goes first" in answer["reason"]


def test_a_reserve_of_zero_turns_the_check_off(
    order: Order,
    tmp_path: Path,
) -> None:
    run = run_folder(tmp_path, providers=["kittl", "kie"], kittl_reserve_per_day=0)

    unread = order(run)
    short = order(run, *kittl(1, "2026-12-11T14:42:28.000Z"))

    assert unread["providers"] == short["providers"] == ["kittl", "kie"]
    assert "check is off" in short["reason"]


def test_order_records_the_balances_it_saw_in_the_run_folder(
    order: Order,
    tmp_path: Path,
) -> None:
    run = run_folder(tmp_path, providers=["kittl", "kie"], kittl_reserve_per_day=10)

    answer = order(run, *kittl(412, "2026-12-21T09:00:00.000Z"))

    seen = json.loads((run / "providers.json").read_bytes())
    assert seen["seen_at"] == NOW
    assert seen["kittl"] == {"remaining": 412, "expires": "2026-12-21T09:00:00+00:00"}
    assert seen["kie"] == {"credits": 1840}
    assert (seen["providers"], seen["reason"]) == (answer["providers"], answer["reason"])


def test_order_records_no_balance_it_couldn_t_read(
    order: Order,
    designs: ModuleType,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(designs, "kie_credits", lambda: None)
    run = run_folder(tmp_path, providers=["kittl", "kie"], kittl_reserve_per_day=10)

    order(run)

    seen = json.loads((run / "providers.json").read_bytes())
    assert (seen["kittl"], seen["kie"]) == (None, None)
    assert seen["providers"] == ["kie", "kittl"]


def test_kie_s_credits_are_read_with_the_run_s_key(
    designs: ModuleType, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(designs.kie, "api_key", lambda: "secret-key")
    monkeypatch.setattr(designs.kie, "balance", lambda key: 1840 if key == "secret-key" else 0)

    assert designs.kie_credits() == 1840

    def no_key() -> str:
        raise SystemExit("Set KIE_API_KEY")

    monkeypatch.setattr(designs.kie, "api_key", no_key)
    assert designs.kie_credits() is None


@pytest.mark.parametrize("providers", [["kie", "kittl"], ["kie"], ["kittl"]])
def test_the_reserve_leaves_an_order_without_kittl_before_kie_alone(
    order: Order,
    tmp_path: Path,
    providers: list[str],
) -> None:
    run = run_folder(tmp_path, providers=providers, kittl_reserve_per_day=10)

    answer = order(run, *kittl(1, "2026-12-11T14:42:28.000Z"))

    assert answer["providers"] == providers
    assert "doesn't apply" in answer["reason"]


def test_a_budget_without_an_order_takes_the_app_s_defaults(
    order: Order,
    tmp_path: Path,
) -> None:
    run = run_folder(tmp_path)

    plenty = order(run, *kittl(5500, "2026-12-11T14:42:28.000Z"))
    short = order(run, *kittl(49, "2026-12-08T12:00:00.000Z"))

    assert (plenty["providers"], plenty["reserve_per_day"]) == (["kittl", "kie"], 10)
    assert short["providers"] == ["kie", "kittl"]


def test_the_generate_prompt_holds_the_rules_and_states_the_key_colour_twice(
    designs: ModuleType,
) -> None:
    prompt = designs.generate_prompt("A woodcut badge of the dog.", text="REX")

    first, last = prompt.split("\n\n")[0], prompt.split("\n\n")[-1]
    assert "#FF00FF" in first
    assert "#FF00FF" in last
    assert "A woodcut badge of the dog." in prompt
    assert '"REX"' in prompt
    assert "shirt colour" not in prompt.lower()


def test_with_no_buyer_text_the_prompt_asks_for_no_lettering(designs: ModuleType) -> None:
    prompt = designs.generate_prompt("A woodcut badge of the dog.", text=None)
    assert "no text" in prompt.lower()


def test_an_edit_sends_the_current_version_with_the_change(
    designs: ModuleType, kie: FakeKie, tmp_path: Path
) -> None:
    run = run_folder(tmp_path)
    current = tmp_path / "versions" / "v1.png"
    current.parent.mkdir()
    version = Image.new("RGBA", (4500, 5400), (0, 0, 0, 0))
    version.paste((200, 30, 30, 255), (500, 150, 4000, 4800))
    version.save(current)
    change = run / "change.txt"
    change.write_bytes(b"Make the collar red.")

    designs.main(
        [
            "edit",
            str(run),
            "gpt-image-2",
            *map(str, (current, run / "edit.png", "--change", change)),
        ]
    )

    assert kie.tasks[0]["urls"] == ["https://kie/v1-keyed.png"]
    with Image.open(run / "v1-keyed.png") as sent:
        assert (sent.mode, sent.size) == ("RGB", (1536, 2048))
        assert sent.getpixel((8, 8)) == MAGENTA
        assert sent.getpixel((768, 1024)) == (200, 30, 30)
    assert "Make the collar red." in kie.tasks[0]["prompt"]
    assert "#FF00FF" in kie.tasks[0]["prompt"]


def test_spend_prints_the_runs_total_for_the_output(
    designs: ModuleType,
    kie: FakeKie,
    tmp_path: Path,
    photo: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    run = run_folder(tmp_path)
    make(designs, run, photo, "gpt-image-2")
    make(designs, run, photo, "nano-banana-2.1")
    capsys.readouterr()

    designs.main(["spend", str(run)])

    assert json.loads(capsys.readouterr().out) == {"generations": 2, "spend": 0.08}


def test_the_api_key_never_reaches_the_ledger_or_the_prompt_file(
    designs: ModuleType, kie: FakeKie, tmp_path: Path, photo: Path
) -> None:
    run = run_folder(tmp_path)
    make(designs, run, photo)

    written = [p.read_bytes() for p in run.rglob("*") if p.is_file() and p.suffix != ".png"]
    assert all(b"secret-key" not in data for data in written)


def test_with_no_style_reference_the_prompt_names_only_the_photo(designs: ModuleType) -> None:
    with_reference = designs.generate_prompt("A badge.", text="REX", reference=True)
    without = designs.generate_prompt("A badge.", text="REX", reference=False)

    assert "second attached image is the style reference" in with_reference
    assert "second attached image" not in without
    assert "attached image is the buyer's photo" in without
    assert "\n\n\n" not in without


def test_a_crop_box_is_given_as_shares_of_the_photo(designs: ModuleType, tmp_path: Path) -> None:
    photo = tmp_path / "photo.jpg"
    Image.new("RGB", (400, 300), (120, 90, 60)).save(photo)

    designs.main(
        ["crop", str(photo), str(tmp_path / "crop.png"), "--box", "0.25", "0", "0.75", "0.5"]
    )

    with Image.open(tmp_path / "crop.png") as crop:
        assert crop.size == (200, 150)


def test_a_base_url_points_every_kie_call_at_another_host(
    designs: ModuleType, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The seam the real-T3 e2e run uses to reach its fake Kie server."""
    monkeypatch.setattr(designs.kie, "API", designs.kie.API)
    monkeypatch.setattr(designs.kie, "UPLOAD", designs.kie.UPLOAD)
    monkeypatch.setenv("KIE_BASE_URL", "http://127.0.0.1:8123/")

    designs.use_base_url()

    assert designs.kie.API == "http://127.0.0.1:8123/api/v1"
    assert designs.kie.UPLOAD == "http://127.0.0.1:8123/api/file-stream-upload"


def test_without_a_base_url_kie_calls_go_to_kie_ai(
    designs: ModuleType, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("KIE_BASE_URL", raising=False)

    designs.use_base_url()

    assert designs.kie.API == "https://api.kie.ai/api/v1"
