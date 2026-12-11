---
title: "Gallery overlays"
---

# Gallery overlays - approved: colour chips add mockups (a chip menu adds another or removes one), each tile's Edit opens the layers dialog; Cancel or Save

- **Who:** the seller, at a desk, on the editor's Listing Images tab of a custom listing (`custom-metal-guitar-pet`). Stock listings get the same dialog without sample sources.
- **One job:** change one mockup image's sample and put a sample's photo (or proof, or a library image) on a tilted Polaroid in a corner, and see it before saving.
- **Mode:** Operate.
- **Flow:**
  1. Add a mockup as today: an unselected colour chip in the template list. It gets the newest proof and no overlays. A selected chip opens a menu: add another image in that colour, or remove one (several images: pick which). A chip with more than one image shows the count.
  2. Each mockup tile has one **Edit** button (no sample select on the tile).
  3. The edit dialog (layers): sample and proof, add / remove / reorder overlays, Polaroid image, caption, corner, fit, live preview, Cancel or Save. Template and colour are shown, not edited. Two Polaroids may share a corner; the dialog says they'll overlap.
  4. The image picker (sample photo, sample proof, media library, Upload new with a name clash prompt).
  5. A broken overlay (its sample gone) blocks the image with an issue.
- **Decided:** dialog B (layers). No "Save as a new image": a second image in a colour comes from the chip menu. v1 (tile panel vs Add image dialog) and v2 (three dialogs) are on the archive board.
- **Content:** `docs/features/gallery-overlays-20261211/plan.md`; samples s1-s7; committed stand-in photos in design/assets; Gochi Hand (OFL) in design/assets/gallery-overlays.
- **Out of scope:** overlays on the seller's own photo files, on listing templates, on order proof mockups; entry ids are never shown.
