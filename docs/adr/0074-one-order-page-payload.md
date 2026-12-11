# ADR-0074: One order page payload for every receipt

Status: accepted. First recorded 2026-12-09. Builds on ADR-0070 (one order record per receipt).
Amended 2026-12-11: the server picks the receipt's Next step (see *One Next step*).

The order page used to load two shapes. `GET /api/follow-ups/{receipt}` gave a `FollowUpRow`
for any order. `GET /api/orders/{receipt}` gave an `OrderPage` for a custom order only. The SPA
picked its layout by which one answered, reloaded both after a follow-up action on a shipped
custom order, and ran a separate event-stream hook for regular orders. Both shapes carried the
same receipt fields: the stepper, the timeline, the asking card and the conversation id.

Since ADR-0070 every receipt has one order record with its follow-up, so one payload serves
every order:

- `GET /api/orders/{receipt}` answers `OrderPage` for any order: `receipt`, `conversation_id`,
  `phase`, `stages`, `timeline` (the log, which the event stream counts), `ended` (the stream
  has ended), `entries` and `asking`, then `custom` (`CustomPage`, or `null` for a regular order)
  and `follow_up` (`FollowUpRow`, the follow-up's own fields).
- Every action on the page answers with that payload. This covers the custom order's routes
  under `/api/orders/{receipt}/…` and the follow-up's under `/api/follow-ups/{receipt}/…`
  (`sent`, `skip`, `unskip`, `prepare-review-request`, `reading`). The SPA shows
  the answer, and no second load follows.
- `GET /api/follow-ups/{receipt}` is gone. The messages tab's routes under `/api/follow-ups/`
  stay as they were.

The SPA has one `OrderView` and one `useOrderPage`. The custom part's Next card shows until the
follow-up owns the receipt, and the follow-up's Next card from then on. A regular order's page
shows its item and facts where a custom order shows its design and buyer. What the seller sees
and can do is unchanged.

**One Next step (amendment, 2026-12-11).** The SPA used to rebuild what the receipt shows next
in four places. The page and the Orders list ranked the cases differently, and only the custom
part had a server-made Next card. `receipt_shown` now decides it once, and both payloads carry
the answer. `OrderPage` and `OrderRow` each have `label`, `tone`, `group`, `waiting` (the
stepper's look) and `next_step`. A `NextStep` is the custom part's `NextCard` plus a `kind`. It
is the first that applies of `printify_approval`, `custom` (the custom part's card, in its
phase), `due_message`, `reply`, `review_request` and `standing`. The kind tells a page or a list
which buttons go with the step, and neither ranks the cases itself. Approving in Printify comes
first because nothing else moves until the order is approved. The page and the list now show
the same step for a receipt.
