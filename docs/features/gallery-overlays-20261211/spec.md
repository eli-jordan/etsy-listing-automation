# Gallery overlays spec

Status: agreed with the seller on 2026-12-11, in a grilling session and three rounds of mockups.
This document owns **what** the feature does. Related documents:

- [interactions.md](interactions.md) owns UI behaviour;
- [technical-design.md](technical-design.md) owns how it is built;
- [plan.md](plan.md) owns the delivery sequence.

## Why

`custom-metal-guitar-pet` has three hand-made gallery images (`./gallery/*-with-photo.png`). Each
shows a sample's proof on a mockup, with the sample's pet photo on a tilted polaroid card in one
corner. They were made with `/api/mockup-preview` and a Pillow script. They go stale whenever a
sample's proof or photo changes, and the script uses Segoe Print, a font only Windows has. The app
should make these images itself, the way it renders every other mockup.

## Overlays

An **overlay** is something drawn on top of a listing's mockup image. It is its own thing and
never names a template. You pick a mockup, then add overlays to it.

| Decision | Choice |
|---|---|
| Where overlay types live | Built into the app, in code. A type may ship its own asset. No config files. |
| First type | **Polaroid**: one image in a square window on an off-white card, a handwritten caption below it, a soft shadow, and a fixed tilt per corner. Size and margin scale with the mockup's width. The reference is the hand-made images: a 580 × 700 card, a 520 px photo and a 70 px margin on a 2048 px mockup, with tilts of about −6°, 5° and −5°. |
| How many | A list per image. List order is paint order, so later overlays sit on top. Two overlays may share a corner; they overlap, and the editor says so. |
| Placement | One corner per overlay: bottom-right, top-right, bottom-left or top-left. Defaults to bottom-right. |
| Image sources | A sample's photo (if the photo is replaced, the image follows it), a sample's proof, any media library file, or a new upload. |
| Uploads | Saved to the shop-wide `common-media/`. If the name is taken, the app asks before overwriting. |
| Caption | Empty by default. Set in **Gochi Hand** (OFL), bundled with the app. System fonts would break byte-identical renders across Windows, ubuntu CI and release wheels. |
| Fit | Fill (crop, centred) or Whole (fit inside, on the card colour). Defaults to Whole for a proof and Fill for anything else. |
| Stock listings | Overlays work there too. Sample sources aren't offered, and a new Polaroid starts with no image. |

**v1 scope:** mockup entries on listings, stock and custom, plus moving `custom-metal-guitar-pet`'s
three hand-made images onto Polaroid overlays. **Not in v1:** overlays on plain file entries, on
listing templates, or on order proof mockups. The overlay code stays generic, so orders can use it
later.

## Each gallery entry is its own image

Today the app identifies a gallery mockup by `(template, colour)`. Two entries on the same template
and colour silently share one render and the first entry's sample. Overlays make repeated
template-and-colour entries normal, so that has to change.

| Decision | Choice |
|---|---|
| Image content | Each entry is drawn from its own template, colour, sample and overlays. Identical entries share one render. |
| Stable name | Every mockup entry has an `id`: a readable slug made from template and colour when the entry is created, such as `cc1717-folded-with-hat-and-leaf-mustard`, with `-2`, `-3` and so on when the name is taken. The Etsy image id is stored under it. |
| Id lifetime | The app never changes an id and the editor never shows it. Changing one by hand in YAML makes it a new Etsy image. |
| Editing an entry | Changing its sample or overlays replaces the Etsy image in the same slot. |
| File entries | A bare string still works and uses its path as its name. `{ref: ..., id: ...}` gives a file entry an explicit id. |
| Who assigns ids | Whatever writes `listing.yaml`: the editor, batch creation, `etsy-listings new` and creating a listing from a listing template. Listing templates may leave ids out. |
| Ids required | Yes, for mockup entries, once the workspaces are migrated. |
| Colour photos | Etsy's per-colour image is the first entry for that colour with no overlays. If every entry for the colour has overlays, it's the first one. |

```yaml
media:
- id: cc1717-folded-with-hat-and-leaf-mustard
  template: cc1717-folded-with-hat-and-leaf
  colour: mustard
  sample: {id: s2, proof: v2}
- id: cc1717-folded-with-hat-and-leaf-mustard-2
  template: cc1717-folded-with-hat-and-leaf
  colour: mustard
  sample: {id: s2, proof: v2}
  overlays:
  - type: polaroid
    image: {sample_photo: s2}      # or {sample_proof: {id: s5, proof: v2}} or {ref: common-media/x.png}
    corner: bottom-right
    caption: your photo
    fit: fill                      # optional; omitted means the source's default
- common-media/cc1717-size-guide-male-and-female.png
- {ref: ./gallery/lifestyle.jpg, id: lifestyle-porch}
```

## When an image can't be made

An overlay whose image is gone blocks deploying, the same way today's removed-sample issue does. This
covers a removed sample, a sample with no photo, a deleted proof and a missing file. Two images can
now share a template and colour, so the issue names the gallery position, for example: "Image 5:
the Polaroid's photo came from sample s8, which was removed. Choose another image or remove the
Polaroid." The editor offers both fixes in place (interactions, *A broken overlay*).

## Migration and rollout

ADR-0073 retired one-off migration commands, so this migration is a script in `scripts/`, not part
of the CLI, and it is deleted once the workspaces are migrated.

1. **The stack merges.** It adds entry ids, the migration script and overlays.
2. **Deploy**, with the seller's OK:
   1. stop the service;
   2. back up;
   3. run the script on the live and sim workspaces, giving every mockup entry an id and renaming
      the lockfiles' Etsy refs from `template:colour` to the id, so nothing is re-uploaded;
   4. restart on the new code.
3. **A follow-up PR deletes the script.**
4. **The seller replaces** the three hand-made `./gallery/*-with-photo.png` entries in
   `custom-metal-guitar-pet` with mockup entries carrying a Polaroid, using the editor.
