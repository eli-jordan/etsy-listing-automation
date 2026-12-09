# marver

This repo designs with marver. Before any design or canvas work, read design/AGENTS.md and follow it - it is binding.

## Styling

The app is moving from stylesheets to Tailwind v4 utilities (`src/tailwind.css`: utilities only, no preflight, imported last in `main.tsx`).

- Put utilities on the element's existing `className`. The theme is the design system's variables in `index.css` (`bg-accent-100`, `p-3` for `--space-3`, `rounded-md`, `font-heading`), so use a named token, and an arbitrary value (`text-[13px]`) only for a value the tokens don't carry.
- A utility string repeated across components becomes a component or an `@utility` in `src/tailwind.css`.
- Keep a stylesheet only for what utilities express badly: complex selectors, `:has`, keyframes and third-party overrides.
- Utilities that compute differently from the CSS they look like:
  - `items-start`, `content-start` and `self-start` are `flex-start`, and `justify-self-end` is `flex-end`; write `[align-items:start]` or `[justify-self:end]`.
  - `grid-cols-1` is `repeat(1, …)`; write `grid-cols-[minmax(0,1fr)]`.
  - `rounded-full` is not `50%` or `999px`; use `rounded-[50%]` or `rounded-pill`.
  - There are no `shadow-*` utilities: Tailwind's stack several shadows, so write `[box-shadow:…]`.
  - Shorthands (`border: none`, `background: transparent`, `border-top: none`) also reset colours and positions, so write them as arbitrary properties (`[border:none]`).
  - Tailwind emits arbitrary properties after every named utility, so `[font:inherit]` wipes out a `font-semibold` on the same element. Set the longhands instead (`font-[inherit] text-[length:inherit] leading-[inherit]`).
  - The global `button` rule builds to `background: 0 0`, so a button whose old rule set `background: <colour>` needs `[background:var(--color-x)]`; `bg-x` leaves the position at `0px 0px`.
  - `translate-x-*` sets `translate`, not `transform`; write `[transform:translateX(-50%)]`.
  - The theme starts from `--*: initial`, so scale utilities whose value is a theme variable (`tracking-normal`, `tracking-wide`) set nothing; write `tracking-[0]`.
  - `font: inherit` also inherits `font-variant`, so a parent's `tabular-nums` reaches the element; the longhands don't, so add `[font-variant:inherit]`.
  - Arbitrary media variants sort by their text, not their width: two that overlap (`[@media(max-width:950px)]:` and `[@media(max-width:580px)]:`) may apply in the wrong order, so make the wider one exclude the narrower (`[@media(max-width:950px)_and_(not_(max-width:580px))]:`).
- A rule scoped by an ancestor (`.mg-frame .x`) becomes the variant `[.mg-frame_&]:`, which keeps its selector and specificity. Tailwind reads `_` as a space, so escape underscores in the ancestor's name: `[.tsheet\_\_dialog_&]:` in a JSX attribute.
- A utility comes after every stylesheet rule, so it also beats a later rule of the same specificity that used to override it: `w-[380px]` for `.confirm-dialog` beat phone/base.css's `.modal-dialog { width: 100% }` on the same element. Leave a class in CSS when another class on its element sets the same property, or when a `className` prop merges in utilities for the same property.
- A rule that shows a child on its ancestor's hover (`.row:hover .card`) becomes `group/<name>` on the ancestor and `group-hover/<name>:` on the child. Name every group, since one hover card can hold another (the listing card holds a status badge).
- Tailwind finds classes by scanning the source as text, so `py-2${x ? " a" : ""}` hides `py-2`: always leave a space before `${`.
- Every conversion must leave every element's computed style unchanged. Check it with the style snapshot: `npm run build`, then run `pytest -m capture tests/browser/test_style_snapshot.py` with `STYLE_SNAPSHOT_DIR` set, before and after, and compare with `uv run python scripts/style_diff.py <before> <after>`.

## Phone layout

Phones are `PHONE_QUERY` in `src/phone/usePhone.ts`: `(max-width: 700px)`, or a phone held sideways (`PHONE_LANDSCAPE_QUERY`: a coarse pointer, landscape, at most 500px tall). Everything else is the desktop layout, which phone work leaves pixel-identical; a short desktop window has a fine pointer, so it stays desktop.

- Style a phone with Tailwind's `phone:` variant on the element's `className`, beside its desktop utilities (`flex-col phone:flex-row`), and sideways-only rules (the nav rail, two-column layouts, centred sheets) with `phone-landscape:`, so portrait never sees them. Both variants are defined in `src/tailwind.css`.
- What utilities express badly (`:has`, sibling and descendant selectors, keyframes) stays in `src/phone/<area>.css`, each file wrapped in the query spelled out in full and imported last through `src/phone/index.css`; sideways-only rules go in a `PHONE_LANDSCAPE_QUERY` block in the same file. `phoneQuery.test.ts` fails on any other spelling, and on a `phone:` variant that drifts from `PHONE_QUERY`.
- A phone rule overrides a desktop rule, so convert the two together: a desktop utility beats a plain phone rule of the same specificity.
- Phone-only markup and behaviour render behind `useIsPhone()` (or `useIsPhoneLandscape()`), both false in jsdom, so Vitest sees the desktop DOM. Sheets go through `PhoneSheet` or `SheetGrabber`.
  - `SheetGrabber` also makes the sheet modal on the phone (`usePhoneModal`): the page behind stops scrolling, focus moves in and Tab stays inside, and Back closes the sheet through a history entry of its own (`sheetHistory.ts`). Pass `head` to make the title row a drag zone too. A sheet that must not be dismissed yet passes a null `onDismiss`: still modal, no grab bar.
- Every swipe goes through one of two modules in `src/phone/`, which own the motion so every page feels the same. Never write transforms, timers or a reduced-motion check for a gesture in a page, and never import `useSwipe` outside `phone/` (lint refuses it).
  - `usePager(zone, { items, current, onPick })` for a sideways swipe between items in order: editor tabs, Admin sections, the template switcher, the Lightbox's pictures. It follows the finger 1:1, resists past either end, slides out in 110ms, picks, and slides the new item in over 200ms whenever `current` changes. It returns `previous` and `next` for arrows. Options: `moves` (another element moves), `follow` (a share of the finger, for a small element between arrows), `enabled`.
  - `useSheetDrag(zone, { onDismiss })` for pull down to dismiss: every sheet (through `SheetGrabber`), the deploy drawer, the Lightbox's close. It follows down 1:1 and slides out in 180ms. Options: `moves`, `fade`, `grow` (upward drags, for the deploy drawer), `enabled`.
  - The Lightbox's pictures use a third, `useCarousel`, because only there are the neighbours on screen at once, like a native photo viewer: the finger drags the whole strip, a swipe carries on until the neighbour is centred before the index moves, and the strip resists past either end. The caller lays the neighbours a track's width plus `--lightbox-gap` either side.
  - Pull to refresh is a fourth, `usePullToRefresh`, mounted once by the shell (`PullToRefresh`), never by a page. It reads touch events rather than pointers, since a page that scrolls hands a vertical drag to the browser. A page joins in by loading its data through the refresh signal (below).
  - Both are phone and touch only, so a desktop page can mount them unconditionally. Neither acts while the page is pinch-zoomed, so the finger pans. Draggable dividers (`role="separator"`) keep their own drag. Both honour `prefers-reduced-motion`, acting at once. Test a new caller's wiring in a browser test. The motion itself is covered by `usePager.test.tsx` and `useSheetDrag.test.tsx`, which use `src/test/touch.ts`.
- Server data loads through TanStack Query on the one cache in `src/shell/query.ts`: `useData(options)` (no provider needed), shared queries in `src/api/queries.ts`, `setQueryData`/`showAnswer` for an answer an action returned, `invalidateQueries` when something changed here. A page reloads its live data through the refresh signal, never a `window` focus listener of its own: give the query `meta: { refresh: "page" }`, or call `onRefresh(load)` inside an effect for a load that isn't a query. It fires when the app comes back to the front (window focus, or the page becoming visible again, which is all an iPhone Home Screen app gets) and on a phone's pull down, which shows its spinner until the loads settle. Data the shell shows on every page passes `refresh: "shell"` (`page: false`), so it alone doesn't make a page pullable.
- Push notifications live in `src/push/` (ADR-0072): `support.ts` reads what this browser can do and registers `public/sw.js` once from `main.tsx`, `usePush` turns this device on and off, and the shell mounts `useAppBadge` and `useOpenFromPush`. Only the shell sets the Listings icon's badge; a page never calls `setAppBadge` or `clearAppBadge`. `sw.js` leaves a declarative push alone on WebKit, since showing it there replaces Safari's notification and its badge.
- The editor head's "⋯" sheet closes as soon as an action is picked, so an action there reports its error through `HeadAlert` (`pages/editor/HeadAlert.tsx`), which a phone shows under the head. Something fixed-position inside a tab (a toast) goes on `document.body` on a phone: the tab swipe's transform would carry it along.
- Phone wording keeps each desktop sentence one text node (a single template-string expression), since splitting it into new nodes shifts its kerning on the desktop.
- Phone browser tests use the `phone_page` fixture (`phone_landscape_page` sideways) and `swipe` from `tests/support/mobile.py`. After a swipe, use `click()` rather than `tap()`: emulated touch drops that tap's click.
