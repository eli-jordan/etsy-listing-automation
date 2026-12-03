---
title: "Custom designs settings"
---

# Custom designs settings - three redesigns of Admin → Settings → Custom designs; V3 Tabs picked and clickable (v3-5-prototype), now Orders and Design agent only

Audience: the shop owner at a desktop (1920 wide), now and then on a phone. Mode: Operate.

One job: set how custom orders run, see at a glance whether design runs can start, and word the buyer messages.

Today: one long card of label/input pairs with long grey hints, every setting the same weight; the T3 project is a raw id, the spend shows "0.6000000238418579", and seven textareas edit the buyer messages with the placeholder names and file paths above them. Nothing says whether the setup is healthy.

Variations (rows on the board):
1. Everyday first: the order policy on top, the design agent and print files folded to one line of facts, buyer messages listed with a filled sample and edited in place.
2. Health first: a strip for T3, Kittl, Kie and print files, then two columns (buyer-facing left, machinery right); a message opens in a side sheet.
3. Tabs: Orders, Design agent, Print files, Buyer messages; Orders pictures the order's timeline and revision prices, messages are a master-detail list.

Every variation: T3 project as status + Set up, or a picker of `t3` projects; units on every number; buyer messages with plain-name placeholder chips, a preview filled from a sample order, and Reset to default; an unhealthy state (T3 needs setup or not chosen, Kittl under the reserve).

Content: the shop's settings.yaml values (24 / 48 hours, 2 free revisions, $5.50, 3 to 7 days, Kittl then Kie, 10 credits a day kept, 1 run at once, 20 minutes, 8 images, $0.60, Real-ESRGAN x4plus, 2.5%) and the shop's default message templates.
Round 2 (2026-12-03): the seller picked V3 and asked for it as one clickable frame, with each buyer message's file searchable and selectable from common copy, and editable.

Round 3 (2026-12-03): Print files left the page (defaults hard-coded for now), and buyer messages moved to each custom listing (scene listing-buyer-messages). v1 on the archive board holds the page before.

Out of scope: app code; Kittl and Kie balances and the T3 project list need new endpoints.
