# Phone layouts

On a phone (at most 700px wide, or a touch phone held sideways at most 500px tall) the app keeps its features but changes their shape. The sidebar becomes a bottom tab bar (a left rail sideways), dialogs become bottom sheets that swipe down to close, editor tabs and Admin sections swipe sideways, and buttons that open Etsy wait for the computer. Desktop pages are unchanged.

## Sub-features

- `phone-shell` shows the bottom tab bar with short labels (Templates, Mockups, Orders), or a left rail sideways, and hides the orders badge.
- `phone-listings` shows listings as a card list with radiogroup filters, a row actions sheet and, in portrait, a floating `New listing` button; Dashboard stat cards become links.
- `phone-editor` uses a compact head with a `More actions` sheet, short tab labels (`Images`, `Details`, `Messages`), swipes between tabs, opens `Add media` as a sheet and moves gallery tiles with a move bar.
- `phone-deploy` pins `Apply` above the tab bar and makes the batch drawer a bottom sheet.
- `phone-admin` turns Admin sections into chips that swipe, and save errors into a toast.
- `phone-calibrator` replaces the template rail with a switcher and uses finger-sized grips.
- `phone-orders` shows orders as lists, the order page as one column with `Step n of 5`, a full-screen design editor, and `Send from your computer` for Etsy hand-offs.

## How to get to it (user POV)

- Open the app on a phone, or in a narrow window (at most 700px wide).
- Hold the phone sideways for the landscape layout.

## Driving it with verify.py

Preconditions:

- A fresh launch. Phone steps run in a journey: `with j.phone() as page:` gives a page in `tests.support.mobile.PHONE_CONTEXT` (390×844, touch, mobile), and `with j.phone(landscape=True) as page:` gives 844×390. Swipe with `j.swipe(page, start, end)`.

- **Shell.** `j.goto("/", page)`. `page.locator(".sidebar").get_by_role("link", name="Custom orders", exact=True)` shows `Orders`; tapping `Listings` gives it `nav-item--active`.
- **Listings.** `j.goto("/listings", page)`. `get_by_role("list", name="Listings")` has two listitems; match a card by text with `exact=False`, since its text runs on past the name. `More actions for take-a-hike-classic` opens a sheet with `Delete` and `Cancel`.
- **Editor.** `j.goto("/listings/take-a-hike-classic", page)`. Swipe left across the top of the pager: `box = page.locator(".editor-pager").bounding_box()`, then `j.swipe(page, (330, box["y"] + 14), (90, box["y"] + 14))`. The active tab (`.tabs .seg-opt--on`) becomes `Pricing`. `More actions` opens dialog `take-a-hike-classic` with `Create listing template` and `Done`. On `/listings/take-a-hike` the last tab reads `Messages`.
- **Order.** `j.goto("/orders/4271093390", page)`. Group `Step 2 of 5: Proof` shows Ines's progress. In `region "Next step"`, tap `Send from your computer`: the card reads `Ready on your computer: open this order there and press Reply with price.` `Make it anyway` still works on the phone.
- **Admin.** `j.goto("/admin", page)`. `navigation "Admin sections"` shows chips. Swipe left across `page.locator(".adm-body > div").last`: the page walks to the next section (`?section=defaults`).
- **Landscape.** `with j.phone(landscape=True) as page:` and `j.goto("/listings", page)`. The left rail shows, `+ New listing` sits in `.page-head`, and there is no `.m-fab`.
- **Proof.** `j.shot(name, page)` and `j.snap(name, page)` per layout, portrait and sideways.

## Gotchas

- Start an editor swipe near the pager's top edge (`y + 14`): lower down, fields and sliders take the drag for themselves and the tab doesn't change.
- After a swipe, use `click()`, not `tap()`: emulated touch drops that tap's click.
- Bottom sheets and the floating `New listing` button are portrait only. Sideways, dialogs stay centred and `+ New listing` moves into the page head.
- `.adm-body > div` matches more than one element; swipe on `.last`.
- A sheet closes by swiping down on `.sheet-grabber`, by Escape or by Back, each through its own history entry.
- Swipes do nothing while the page is pinch-zoomed, and `prefers-reduced-motion` makes them act at once.
- Phone wording differs from desktop (`Deploy →` keeps the accessible name `Deploy changes →`; the deploy back control is a button named after the listing). Assert accessible names, not visible labels.
- A narrow desktop window without touch gets the phone layout by width, but swipes need touch: use `j.phone()`.
