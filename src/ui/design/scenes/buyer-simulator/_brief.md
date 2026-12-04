---
title: "Buyer simulator"
---

# Buyer simulator - a fake Etsy inbox for driving a custom order by hand, as seller or buyer (wireframe, 2026-12-04)

Audience: the shop owner testing the custom-order flow on a laptop, in their real Chrome with the real Studio assist extension. Mode: Operate.

One job: play both sides of a post-purchase custom-order conversation against a test app (copy of the live workspace, fake Etsy + Printify, real design runs) without a real listing or order.

Flow:
1. Inbox (fake buyers, Etsy-shaped rows, unread state) - "New buyer purchase", "Run hourly check now".
2. Buyer purchases: listing, variant, personalisation answers, checkout note, photo -> fake receipt, intake runs now.
3. Conversation, sending as Seller: Etsy-shaped reply box; the extension's tray fills it; you press Send.
4. Conversation, sending as Buyer: plain composer with text + photos; the extension captures the new bubble.
5. Fake orders page (/your/orders/sold?order_id=...) - where the test app's Send links land; the extension hands off to the conversation.

Out of scope: pre-purchase and regular-order flows, Printify fulfilment past on_hold, paying for an extra revision, Etsy pixel fidelity.
