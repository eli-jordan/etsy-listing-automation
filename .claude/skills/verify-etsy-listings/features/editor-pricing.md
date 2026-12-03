# Pricing

The Pricing tab sets the listing's price per size, either from a shared pricing plan or typed in per size.

## Sub-features

- `pricing-plan` chooses a pricing plan from `pricing-plans/`.
- `pricing-size` edits one size's price.

## How to get to it (user POV)

- Open a listing and choose the `Pricing` tab.

## Driving it with verify.py

Preconditions:

- A fresh launch. `take-a-hike-classic` has inline prices (`M: 349 NOK`) and no plan; `pricing-plans/tee-basic.yaml` (S and M at 249 NOK) is seeded.

- **Size price.** Run `verify.py browser goto /listings/take-a-hike-classic`, `verify.py browser click --css ".tabs .seg-opt" --text "Pricing"`, `verify.py browser fill --label "Price for size M" --fill 399` and `verify.py browser press Tab`. Wait for `j.listing("take-a-hike-classic")["prices"]["M"] == "399 NOK"`.
- **Plan.** The `Plan` select reads `No plan selected`. Run `verify.py browser select --label Plan --exact --option tee-basic`. Wait for `pricing_plan: pricing-plans/tee-basic.yaml` in `listing.yaml`.
- **Proof.** Screenshot the tab and read back `prices` and `pricing_plan`.

## Gotchas

- A plan applies at once (no debounce); choosing it can replace the inline prices, so run `pricing-size` before `pricing-plan` or relaunch between them.
- Prices save on blur or after the autosave debounce, and the currency is taken from the existing value.
- Plans for a different garment show with ` (different garment)` after their name.
