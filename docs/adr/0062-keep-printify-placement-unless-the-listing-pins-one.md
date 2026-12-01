# ADR-0062: Keep Printify's placement unless the listing pins one

Status: accepted. First recorded 2026-12-01.

The seller sets where a design prints by moving it in Printify's editor,
usually after the design's first sale, when the real print matters. The product
stage used to send every print area centred at full width on each update. Any
later edit to the title, prices or colours therefore silently undid that work.
Mockup positions (ADR-0058) are a separate, approximate setting and never feed
the print.

A listing may pin a placement per design key under `printify_placement`. A
design without a pin keeps Printify's: apply reads the live print area that
shares the most variants with the design's group and re-sends its values.
Matching by variants rather than by design hash lets a revised design keep the
placement the seller chose. A new print area with nothing to inherit is
centred. Unpinned moves in Printify are not drift and cause no apply, because
keeping them is the intended behaviour.

A pinned design that Printify now shows elsewhere is drift only when Printify
differs from both the pin and the placement last sent. If Printify still holds
the last-sent value and the listing changed, that is an ordinary listing
change. The drift makes the product stage run, and apply restores the pin. The
deploy page offers the other resolution, which writes Printify's values into
the pin. Comparisons allow 1e-4 of float noise, because Printify stores the
numbers it is sent.

Each print area records the placement sent. A lockfile from before this
change reads as centred, which is what those products were sent. Only this
stage's comparison reads the field, so upgrading re-applies nothing.

A single listing-wide placement was rejected. Light and dark artwork can differ
in shape. A pin per design key costs one more map level in `listing.yaml`.
