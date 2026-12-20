# Pricing

The Pricing tab sets the listing's price per size, either from a shared pricing plan or typed in per size.

## Sub-features

- `pricing-plan` chooses a pricing plan from `pricing-plans/`.
- `pricing-size` edits one size's price.

## How to get to it (user POV)

- Open a listing and choose the `Pricing` tab.

## Driving it with verify.py

Preconditions:

- A fresh launch. `take-a-hike-classic` has inline prices (S, M and L at 349 NOK, XL 359, XXL 369, XXXL 379) and no plan; `pricing-plans/tee-basic.yaml` (S and M at 249 NOK) is seeded. A real run uses the live profile's sizes and adds the live plans.

- **Size price.** Run `verify.py browser goto /listings/take-a-hike-classic` and `verify.py browser click --css ".tabs .line-tab" --text "Pricing"`. Six inputs show, `Price for size S` to `Price for size XXXL`. Run `verify.py browser fill --label "Price for size M" --fill 399` and `verify.py browser press Tab`. Wait for `j.listing("take-a-hike-classic")["prices"]["M"] == "399 NOK"`.
- **Plan.** The `Plan` select reads `No plan selected` (its empty value). Run `verify.py browser select --label Plan --exact --option tee-basic`. Wait for `pricing_plan: pricing-plans/tee-basic.yaml` in `listing.yaml`. The inline `prices` stay as they were, and `Price for size M` still shows the listing's own 399: the listing's own prices win over the plan's. The `No plan selected` option is gone once a plan is set.
- **Proof.** Screenshot the tab and read back `prices` and `pricing_plan`.

## Gotchas

- A plan applies at once (no debounce) and sits beside the inline prices: choosing it does not replace them.
- Prices save on blur or after the autosave debounce, and the currency is taken from the existing value.
- Plans for a different garment show with ` (different garment)` after their name. The seeded `tee-basic` matches the listing's garment, so a run never shows the suffix unless a recipe adds a plan for another garment.
- Changing the shop currency ([admin-shop](./admin-shop.md)) makes every listing's prices invalid; never run it before a pricing recipe in the same run.
