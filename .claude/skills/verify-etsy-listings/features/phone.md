# Phone layouts

On a phone (at most 700px wide, or a touch phone held sideways at most 500px tall) the app keeps its features but changes their shape. The sidebar becomes a bottom tab bar with a `More` menu (sideways, a thinner bar floating at the bottom), lists become cards that swipe for their actions, dialogs become bottom sheets that swipe down to close, the listing editor becomes a list of sections, Admin sections swipe sideways, data pages pull to refresh, drafted messages get full-width glass review and send buttons, and a button that would open Etsy with nothing drafted waits for the computer. Desktop pages are unchanged.

## Sub-features

- `phone-shell` shows the bottom tab bar (Dashboard, Listings, Orders, Batches, `More`), whose `More` menu holds Mockups, Listing templates and Admin, and hides the orders badge. Detail pages hide the bar and pin Back and `More actions`.
- `phone-listings` shows listings as cards that swipe left for their actions, search and filters in one `Find listings` sheet, and `New listing` under `More actions`; Dashboard stat cards become links.
- `phone-editor` uses a compact head with a `More actions` menu and a round deploy pin (`Deploy changes`), lists the listing's sections as links (`Design`, `Variants`, `Pricing`, `Listing images`, `Listing details`, `Customisation`, `Buyer messages`), opens `Add media` as a sheet and moves gallery tiles with a move bar.
- `phone-refresh` pulls a data page down from the top to reload it.
- `phone-deploy` pins `Apply` above the tab bar and makes the batch drawer a bottom sheet.
- `phone-admin` turns Admin sections into chips that swipe (Connected shops, Notifications, Listing defaults, AI, Template rendering, Custom designs, Backup), and save errors into a toast.
- `phone-calibrator` replaces the template rail with a switcher and uses finger-sized grips.
- `phone-orders` shows orders as cards that swipe for their actions (`Review & send` first when the next step sends a message), with search and filters in one `Find orders` sheet, the order page as one column with `Step n of 5`, full-width glass `Review the … ↓` and `Send` buttons for a drafted message, a full-screen design editor, and `Send from your computer` for an Etsy hand-off with nothing drafted.

## How to get to it (user POV)

- Open the app on a phone, or in a narrow window (at most 700px wide).
- Hold the phone sideways for the landscape layout.

## Driving it with verify.py

Preconditions:

- A fresh launch. Phone steps run in a journey: `with j.phone() as page:` gives a page in `tests.support.mobile.PHONE_CONTEXT` (390×844, touch, mobile), and `with j.phone(landscape=True) as page:` gives 844×390. Swipe with `j.swipe(page, (x0, y0), (x1, y1))`: two `(x, y)` tuples in viewport pixels.

- **Shell.** `j.goto("/", page)`. The bar `page.locator(".sidebar")` shows the links `Dashboard`, `Listings`, `Orders` (`get_by_role("link", name="Orders", exact=True)`) and `Batches`, and button `More` (`aria-haspopup=menu`). `More` opens a `menu` with menuitems `Mockups`, `Listing templates` and `Admin`. Tapping `Listings` gives it `nav-item--active`.
- **Listings.** `j.goto("/listings", page)`. `get_by_role("list", name="Listings")` holds the cards; match a card by text with `exact=False`, since its text runs on past the name. Scroll a card into view, then swipe it left (from its right edge to its left): `Delete` (or `Mark for deletion`) shows, with Etsy and Printify links once the listing is deployed. `More actions` offers `New listing`. Button `Search and filter listings` opens the `Find listings` sheet: searchbox `Search listings`, `Showing n of m listings`, and radiogroups `Status` and `Type`. What is in use shows as chips over the list (`Remove Draft`, `Clear the search`).
- **Editor.** `j.goto("/listings/take-a-hike", page)`. There are no tabs: the page lists the sections as links whose names start `Design`, `Variants`, `Pricing`, `Listing images`, `Listing details`, `Customisation` and `Buyer messages` (a row can carry a summary or an issue count, so match without `exact`). The head has the round pin `Deploy changes`. Choose `Pricing`: the URL becomes `/listings/take-a-hike/pricing`, with select `Pricing plan` and group `Prices`.
- **Orders list.** `j.goto("/orders", page)`. A bare `/orders` shows heading `Needs you 10` over `list "Needs you orders"`, tabs `Orders` and `Follow-ups`, and button `Search and filter orders (on)`. Tap that button: dialog `Find orders` has searchbox `Search orders`, status `Showing 10 of 16 orders` and the filter radiogroups. Search `Lena`: `Showing 1 of 16 orders`, and `Done` leaves her card in `list "Waiting orders"`. `Clear the search` brings back Needs you. Take Ines's card (`get_by_role("listitem").filter(has_text="Ines")`), scroll it into view and swipe it from its right edge to its left: button `Review & send` shows. `click()` it: the URL becomes `/orders/4271093390#outgoing`.
- **Order.** On Ines's order, plain text `Step 3 of 5` shows her progress above `list "Order progress"`, whose nodes read `<Stage>: <state>`. In `region "Next step"` the buttons are `Review the message ↓` (full width, class `btn-glass`) and `Make it anyway`; there is no `Send from your computer`. In `listitem "Message to send"`, `Send` (also `btn-glass`) approves it: the h2 becomes `Extra revision price on its way to Ines` and `j.outbox(4271093390)["state"]` is `approved`. `Make it anyway` still works on the phone.
- **Admin.** `j.goto("/admin", page)`. `navigation "Admin sections"` shows chips. Swipe left across `page.locator(".adm-body > div").last`: the page walks to the next section (`?section=notifications`), which reads `Notifications go to iPhones. Turn them on from the Listings app on your iPhone's Home Screen.`
- **Pull to refresh.** On `/listings`, `j.swipe(page, (190, 200), (190, 420))`: `.pull-refresh` shows while the page reloads.
- **Landscape.** `with j.phone(landscape=True) as page:` and `j.goto("/listings", page)`. The tab bar floats at the bottom, thinner: `.sidebar` measures about 520×34 at y=354 in the 844×390 viewport.
- **Proof.** `j.shot(name, page)` and `j.snap(name, page)` per layout, portrait and sideways.

## Gotchas

- After a swipe, use `click()`, not `tap()`: emulated touch drops that tap's click.
- A card swipe needs the card in view first (`scroll_into_view_if_needed()`), or the drag lands on another element and no actions show.
- Bottom sheets are portrait only. Sideways, dialogs stay centred.
- The `More` menu has no Graphic components entry; on a phone that page is reached only by its URL.
- The Home Screen install, the service worker, the push permission and the app-icon badge need an iPhone: `verified-unreachable`.
- `.adm-body > div` matches more than one element; swipe on `.last`.
- A sheet closes by swiping down on `.sheet-grabber`, by Escape or by Back, each through its own history entry.
- Swipes do nothing while the page is pinch-zoomed, and `prefers-reduced-motion` makes them act at once.
- Phone wording differs from desktop (the editor's deploy control is a round pin named `Deploy changes`; the deploy back control is a button named after the listing). Assert accessible names, not visible labels.
- A narrow desktop window without touch gets the phone layout by width, but swipes need touch: use `j.phone()`.
