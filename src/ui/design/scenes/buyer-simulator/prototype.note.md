**Clickable prototype.** It runs on local state; the test app's work (photo check, generation, classify, deadlines) is faked with short timers.

Walk it:
1. **New buyer purchase** → **Place fake order**. Watch the tray go from checking photo to generating.
2. In the sidebar, **Pick a proof in the test app**. That goes through the orders-page hand-off and lands with the proof inserted. Press **Send**.
3. Switch to **Buyer**. Pick a suggestion: one ending in "?" reads as a question, "print it" as approval, anything else as a change request.
4. While a proof is out, **Skip to next deadline** drafts a reminder; skipping again prints anyway.

Remove the photo at checkout to try the needs-a-photo path: reply as the buyer with **Add photo**.
