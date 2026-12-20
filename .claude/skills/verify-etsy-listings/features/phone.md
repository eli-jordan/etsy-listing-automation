# Phone layouts

On a phone (at most 700px wide, or a touch phone held sideways at most 500px tall) the app keeps its features but changes their shape. The sidebar becomes a bottom tab bar with a `More` menu (sideways, a thinner bar floating at the bottom), lists become cards that swipe for their actions, dialogs become bottom sheets that swipe down to close, editor tabs and Admin sections swipe sideways, data pages pull to refresh, and buttons that open Etsy wait for the computer. Desktop pages are unchanged.

## Sub-features

- `phone-shell` shows the bottom tab bar (Dashboard, Listings, Orders, Batches, `More`), whose `More` menu holds Mockups, Listing templates and Admin, and hides the orders badge. Detail pages hide the bar and pin Back and `More actions`.
- `phone-listings` shows listings as cards that swipe left for their actions, filter chips with a `Filters` sheet, and `New listing` under `More actions`; Dashboard stat cards become links.
- `phone-editor` uses a compact head with a `More actions` menu, short tab labels (`Images`, `Details`, `Messages`), swipes between tabs, opens `Add media` as a sheet and moves gallery tiles with a move bar.
- `phone-refresh` pulls a data page down from the top to reload it.
- `phone-deploy` pins `Apply` above the tab bar and makes the batch drawer a bottom sheet.
- `phone-admin` turns Admin sections into chips that swipe (Connected shops, Notifications, Listing defaults, AI, Template rendering, Custom designs, Backup), and save errors into a toast.
- `phone-calibrator` replaces the template rail with a switcher and uses finger-sized grips.
- `phone-orders` shows orders as lists, the order page as one column with `Step n of 5`, a full-screen design editor, and `Send from your computer` for Etsy hand-offs.

## How to get to it (user POV)

- Open the app on a phone, or in a narrow window (at most 700px wide).
- Hold the phone sideways for the landscape layout.

## Driving it with verify.py

Preconditions:

- A fresh launch. Phone steps run in a journey: `with j.phone() as page:` gives a page in `tests.support.mobile.PHONE_CONTEXT` (390×844, touch, mobile), and `with j.phone(landscape=True) as page:` gives 844×390. Swipe with `j.swipe(page, (x0, y0), (x1, y1))`: two `(x, y)` tuples in viewport pixels.

- **Shell.** `j.goto("/", page)`. The bar `page.locator(".sidebar")` shows the links `Dashboard`, `Listings`, `Orders` (`get_by_role("link", name="Orders", exact=True)`) and `Batches`, and button `More` (`aria-haspopup=menu`). `More` opens a `menu` with menuitems `Mockups`, `Listing templates` and `Admin`. Tapping `Listings` gives it `nav-item--active`.
- **Listings.** `j.goto("/listings", page)`. `get_by_role("list", name="Listings")` holds the cards; match a card by text with `exact=False`, since its text runs on past the name. Scroll a card into view, then swipe it left (from its right edge to its left): `Delete` (or `Mark for deletion`) shows, with Etsy and Printify links once the listing is deployed. `More actions` offers `New listing`. Filters are chips plus `Filters`, which opens the `Filter listings` sheet.
- **Editor.** `j.goto("/listings/take-a-hike", page)`. The tabs read `Variants`, `Pricing`, `Images`, `Details`, `Customisation`, `Messages` (a tab can carry an issue count). Swipe left across the top of the pager: `box = page.locator(".editor-pager").bounding_box()`, then `j.swipe(page, (box["x"] + box["width"] - 30, box["y"] + 14), (box["x"] + 30, box["y"] + 14))`. The active tab (`.tabs .line-tab[aria-selected=true]`) becomes `Pricing`. `More actions` opens the listing's menu with `Create listing template`.
- **Order.** `j.goto("/orders/4271093390", page)`. Plain text `Step 3 of 5` shows Ines's progress above `list "Order progress"`, whose nodes read `<Stage>: <state>`. In `region "Next step"` the buttons are `Send from your computer` and `Make it anyway`. Tap `Send from your computer`: the card reads `Ready on your computer: open this order there and press Reply with price.` `Make it anyway` still works on the phone.
- **Orders list.** `j.goto("/orders", page)`. A bare `/orders` starts filtered: chip `Remove status:needs-you` shows.
- **Admin.** `j.goto("/admin", page)`. `navigation "Admin sections"` shows chips. Swipe left across `page.locator(".adm-body > div").last`: the page walks to the next section (`?section=notifications`), which reads `Notifications go to iPhones. Turn them on from the Listings app on your iPhone's Home Screen.`
- **Pull to refresh.** On `/listings`, `j.swipe(page, (190, 200), (190, 420))`: `.pull-refresh` shows while the page reloads.
- **Landscape.** `with j.phone(landscape=True) as page:` and `j.goto("/listings", page)`. The tab bar floats at the bottom, thinner: `.sidebar` measures about 520×34 at y=354 in the 844×390 viewport.
- **Proof.** `j.shot(name, page)` and `j.snap(name, page)` per layout, portrait and sideways.

## Gotchas

- Start an editor swipe near the pager's top edge (`y + 14`): lower down, fields and sliders take the drag for themselves and the tab doesn't change.
- After a swipe, use `click()`, not `tap()`: emulated touch drops that tap's click.
- A card swipe needs the card in view first (`scroll_into_view_if_needed()`), or the drag lands on another element and no actions show.
- Bottom sheets are portrait only. Sideways, dialogs stay centred.
- The `More` menu has no Graphic components entry; on a phone that page is reached only by its URL.
- The Home Screen install, the service worker, the push permission and the app-icon badge need an iPhone: `verified-unreachable`.
- `.adm-body > div` matches more than one element; swipe on `.last`.
- A sheet closes by swiping down on `.sheet-grabber`, by Escape or by Back, each through its own history entry.
- Swipes do nothing while the page is pinch-zoomed, and `prefers-reduced-motion` makes them act at once.
- Phone wording differs from desktop (`Deploy →` keeps the accessible name `Deploy changes →`; the deploy back control is a button named after the listing). Assert accessible names, not visible labels.
- A narrow desktop window without touch gets the phone layout by width, but swipes need touch: use `j.phone()`.
