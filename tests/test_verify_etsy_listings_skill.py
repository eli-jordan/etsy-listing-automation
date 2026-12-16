"""The verify-etsy-listings skill: its guards keep a run off the seller's live workspace, ports
and secrets, and its feature map keeps the shape the skill's README promises."""

from __future__ import annotations

import json
import re
import sys
from decimal import Decimal
from pathlib import Path

import pytest
from PIL import Image

SKILL = Path(__file__).parents[1] / ".claude/skills/verify-etsy-listings"
sys.path.insert(0, str(SKILL / "scripts"))

import commands  # noqa: E402 -- the skill's scripts folder joins sys.path above
import runs  # noqa: E402 -- as above

FEATURES = SKILL / "features"
SECTIONS = [
    "Sub-features",
    "How to get to it (user POV)",
    "Driving it with verify.py",
    "Gotchas",
]


def a_run(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> runs.RunState:
    monkeypatch.setattr(runs, "RUNS", tmp_path / "runs")
    return runs.new_run("unit")


def test_the_live_workspace_and_anything_inside_it_are_refused() -> None:
    for root in (runs.LIVE_WORKSPACE, runs.LIVE_WORKSPACE / "listings"):
        with pytest.raises(runs.RefusedError, match="live workspace"):
            runs.guard_root(root)


def test_a_root_outside_the_runs_folder_is_refused(tmp_path: Path) -> None:
    with pytest.raises(runs.RefusedError, match="not a throwaway copy"):
        runs.guard_root(tmp_path / "workspace")


def test_a_run_s_own_workspace_passes(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    state = a_run(tmp_path, monkeypatch)
    runs.guard_root(Path(state.workspace))


@pytest.mark.parametrize("port", [8000, 9000])
def test_the_seller_s_and_the_orchestrator_s_ports_are_refused(port: int) -> None:
    with pytest.raises(runs.RefusedError):
        runs.guard_port(port)


def test_an_inherited_workspace_root_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ETSY_LISTINGS_ROOT", str(runs.LIVE_WORKSPACE))
    with pytest.raises(runs.RefusedError, match="env -u ETSY_LISTINGS_ROOT"):
        runs.refuse_inherited_root()


def test_a_run_name_is_used_once(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    a_run(tmp_path, monkeypatch)
    with pytest.raises(runs.RefusedError, match="already exists"):
        runs.new_run("unit")


def test_children_get_the_throwaway_root_and_no_vendor_secrets(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    state = a_run(tmp_path, monkeypatch)
    for name in ("PRINTIFY_API_TOKEN", "ETSY_KEYSTRING", "KIE_API_KEY", "ETSY_LISTINGS_SERVER"):
        monkeypatch.setenv(name, "secret")

    env = commands.child_env(state)

    assert env["ETSY_LISTINGS_ROOT"] == state.workspace
    assert env["USERPROFILE"] == env["HOME"] == state.home
    assert not {"PRINTIFY_API_TOKEN", "ETSY_KEYSTRING", "KIE_API_KEY"} & env.keys()
    assert "ETSY_LISTINGS_SERVER" not in env


def feature_files() -> list[Path]:
    return sorted(p for p in FEATURES.glob("*.md") if p.name != "README.md")


@pytest.mark.parametrize("feature", feature_files(), ids=lambda p: p.stem)
def test_each_feature_file_has_the_four_sections_in_order(feature: Path) -> None:
    text = feature.read_text(encoding="utf-8")
    assert re.match(r"# \S", text), "starts with an H1 title"
    assert re.findall(r"^## (.+)$", text, re.MULTILINE) == SECTIONS
    driving = text.split("## Driving it with verify.py", 1)[1]
    assert driving.lstrip().startswith("Preconditions:")


def test_the_index_links_every_feature_file_and_nothing_else() -> None:
    index = (FEATURES / "README.md").read_text(encoding="utf-8")
    linked = set(re.findall(r"\]\(\./([\w-]+\.md)\)", index))
    assert linked == {p.name for p in feature_files()}


# --- real mode's guards ---------------------------------------------------------------------


class Recorder:
    """A real client's stand-in that records what reached it."""

    def __init__(self) -> None:
        self.calls: list[str] = []

    def __getattr__(self, name: str):
        def call(*args, **kwargs):
            self.calls.append(name)
            return type("Made", (), {"listing_id": 7, "id": "p-1"})()

        return call


@pytest.fixture
def ledger(tmp_path: Path):
    import real

    return real.Ledger(tmp_path)


def test_no_etsy_listing_is_made_active(ledger) -> None:
    import real

    etsy = Recorder()
    guard = real.EtsyListingGuard(etsy, ledger)
    with pytest.raises(real.GuardRefusedError, match="'active'"):
        guard.update_listing(1, 2, {"state": "active"})
    guard.update_listing(1, 2, {"title": "x"})
    assert etsy.calls == ["update_listing"]


def test_only_the_run_s_own_drafts_and_products_are_deleted(ledger) -> None:
    import real

    etsy, printify = Recorder(), Recorder()
    with pytest.raises(real.GuardRefusedError, match="did not create"):
        real.EtsyListingGuard(etsy, ledger).delete_listing(99)
    with pytest.raises(real.GuardRefusedError, match="did not create"):
        real.PrintifyGuard(printify, ledger).delete_product(1, "someone-elses")
    real.EtsyListingGuard(etsy, ledger).create_draft_listing(1, object())
    real.EtsyListingGuard(etsy, ledger).delete_listing(7)
    assert ledger.ids("etsy_listing") == ["7"]
    assert etsy.calls == ["create_draft_listing", "delete_listing"]


def test_no_printify_order_is_created_and_the_refusal_blocks_like_printify_s_own(ledger) -> None:
    import real

    from etsy_listings.core.clients.printify import PrintifyApiError

    orders = Recorder()
    spec = type("Spec", (), {"external_id": "4271093397"})()
    with pytest.raises(PrintifyApiError, match="creating a Printify order") as refused:
        real.PrintifyOrderGuard(orders, ledger).create_order(1, spec)
    assert refused.value.status_code == 403
    assert orders.calls == []
    assert ledger.ids("printify_order_refused") == ["4271093397"]


def test_a_real_buyer_s_receipt_is_never_read_and_none_is_written(ledger) -> None:
    import real

    receipts = Recorder()
    guard = real.ReceiptGuard(receipts, ledger)
    assert guard.receipts_changed_since(1, 0) == []
    with pytest.raises(real.GuardRefusedError, match="reading Etsy receipt 2"):
        guard.get_receipt(1, 2)
    with pytest.raises(real.GuardRefusedError):
        guard.create_receipt_shipment(1, 2)
    assert receipts.calls == []


def test_a_seeded_order_s_receipt_is_made_up_with_a_test_recipient(ledger) -> None:
    import real
    import seed

    receipt_id = seed.RECEIPTS["Blocked on its print file (supply)"]
    receipt = real.ReceiptGuard(Recorder(), ledger).get_receipt(1, receipt_id)
    assert receipt.receipt_id == receipt_id
    assert receipt.name == real.TEST_RECIPIENT


def test_printify_uploads_are_recorded(ledger) -> None:
    import real

    real.PrintifyGuard(Recorder(), ledger).upload_image("4271093397-print.png", b"png")
    assert ledger.ids("printify_upload") == ["p-1"]


def test_spend_sums_every_run_s_reservations_less_refunds(tmp_path: Path) -> None:
    import real

    run = tmp_path / ".state" / "orders" / "1" / "runs" / "1-1"
    run.mkdir(parents=True)
    lines = [
        {"id": "a", "state": "reserved", "cost": 0.03},
        {"id": "b", "state": "reserved", "cost": 0.05},
        {"id": "b", "state": "failed"},
    ]
    (run / "ledger.jsonl").write_text("\n".join(map(json.dumps, lines)), encoding="utf-8")
    assert real.spend(tmp_path) == Decimal("0.03")


def test_the_sign_in_is_never_refreshed_only_recopied_from_the_live_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import real

    from etsy_listings.core import connections
    from etsy_listings.core.clients.etsy.tokens import EtsyAuthError

    live = tmp_path / "live-tokens.json"
    monkeypatch.setattr(real, "LIVE_TOKENS", live)
    monkeypatch.setattr(connections, "etsy_token_store", connections.etsy_token_store)
    real.never_refresh_sign_in()
    root = tmp_path / "ws"
    stale = {"access_token": "1.old", "refresh_token": "r", "scope": "listings_d", "user_id": 1}
    stale |= {
        "expires_at": "2020-01-01T00:00:00+00:00",
        "refresh_expires_at": "2099-01-01T00:00:00+00:00",
    }
    store = connections.etsy_token_store(root)
    store.save(real.StoredTokens.parse(stale))
    live.write_text(json.dumps(stale), encoding="utf-8")
    with pytest.raises(EtsyAuthError, match="never refreshes"):
        store.access_token()

    fresh = stale | {"access_token": "1.new", "expires_at": "2099-01-01T00:00:00+00:00"}
    live.write_text(json.dumps(fresh), encoding="utf-8")
    assert store.access_token() == "1.new"
    assert json.loads(live.read_text(encoding="utf-8")) == fresh


def test_the_seed_has_two_orders_blocked_on_their_print_file(tmp_path: Path) -> None:
    import seed

    from etsy_listings.core.orders import OrderStore

    workspace = seed.build_workspace(tmp_path / "workspace")
    store = OrderStore(workspace)
    for status in ("supply", "print anyway"):
        receipt = seed.RECEIPTS[f"Blocked on its print file ({status})"]
        order = store.require_custom(receipt)
        assert (order.status, order.blocked_reason.cause) == ("blocked", "print_file")
        with Image.open(workspace.order_dir(receipt) / "versions" / "v1.png") as design:
            assert design.getchannel("A").getextrema() == (0, 120), "see-through, so it fails"


@pytest.mark.parametrize(
    ("args", "refused"),
    [
        (["setup"], True),
        (["auth", "etsy"], True),
        (["auth", "--check"], False),
        (["ui"], True),
        (["apply", "take-a-hike", "--publish"], True),
        (["plan", "--all"], False),
    ],
)
def test_a_real_cli_run_refuses_what_would_reach_live_accounts(args, refused) -> None:
    import cli_entry

    assert (cli_entry.refusal(args) is not None) is refused


class Transport:
    def __init__(self) -> None:
        self.requests: list[tuple[str, str]] = []

    def request(self, method: str, path: str):
        self.requests.append((method, path))


def test_only_recorded_uploads_are_archived_and_each_once(ledger, tmp_path: Path) -> None:
    import real

    ledger.add("printify_upload", "u-1")
    ledger.add("printify_upload", "u-2")
    ledger.add("printify_product", "not-an-upload")
    transport = Transport()

    first = real.archive_uploads(ledger, tmp_path, transport)
    again = real.archive_uploads(ledger, tmp_path, transport)

    assert transport.requests == [
        ("POST", "/v1/uploads/u-1/archive.json"),
        ("POST", "/v1/uploads/u-2/archive.json"),
    ]
    assert first == ["Printify upload u-1: archived", "Printify upload u-2: archived"]
    assert all("already archived" in line for line in again)


def test_a_listing_etsy_no_longer_has_reads_as_gone() -> None:
    import real

    from etsy_listings.core.clients.etsy.transport import EtsyApiError

    class Etsy:
        def listing_states(self, ids):
            raise EtsyApiError(404, error=f"Not all requested listings exist. Missing: {ids}")

    assert real.listing_state(Etsy(), 7) is None
