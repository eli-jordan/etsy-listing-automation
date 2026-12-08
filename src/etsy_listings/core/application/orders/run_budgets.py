"""A design run's budget: the ``budget.json`` the skill's helpers count against, and the
listing's models a run may use (technical design, *Providers and budgets*). Shared by the
queue's runs and the seller's sessions."""

from __future__ import annotations

from pydantic import JsonValue

from etsy_listings.core.config.custom_designs import DesignBudgetSettings
from etsy_listings.core.config.custom_listing import PROOF_MODEL_COSTS
from etsy_listings.core.orders.model import CustomPart
from etsy_listings.core.workspace.workspace import Workspace


def run_budget(
    workspace: Workspace,
    order: CustomPart,
    budget: DesignBudgetSettings | None = None,
    models: list[str] | None = None,
) -> dict[str, JsonValue]:
    """``budget.json``: the skill's helpers count generations and spend against it; the app
    backstops the versions a run may add and the models (*Providers and budgets*). Without the
    design editor's budget and models, the shop's ``custom_designs.budget`` and all the
    listing's models apply."""
    shop = workspace.capture_settings().custom_designs
    budget = budget or shop.budget
    allowed = allowed_models(workspace, order.listing) if models is None else models
    return {
        "max_generations": budget.max_generations,
        "max_spend": float(budget.max_spend),
        "max_versions": budget.max_generations,
        "allowed_models": [*allowed],
        # The skill's helper charges these, so the app is the one copy of the prices.
        "model_costs": {m: float(PROOF_MODEL_COSTS[m]) for m in allowed if m in PROOF_MODEL_COSTS},
        # The order the skill tries providers in, from the Admin page's Custom designs panel.
        "providers": [*shop.providers],
        # The Kittl credits a day the seller keeps; the skill's `order` puts Kie first below it.
        "kittl_reserve_per_day": shop.kittl_reserve_per_day,
    }


def allowed_models(workspace: Workspace, listing: str) -> list[str]:
    try:
        custom = workspace.load_listing(listing).custom
    except (OSError, ValueError):
        return []
    return list(dict.fromkeys(proof.model for proof in custom.proofs)) if custom else []
