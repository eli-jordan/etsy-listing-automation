# How listing and mockup tools apply image overlays across many listings

Date: 2026-12-12. Question: how do Etsy bulk-listing apps, print-on-demand (POD) platforms, mockup
generators, template render APIs and marketplace badge apps let sellers put overlays, badges, text
or layer templates on listing images across many listings at once? We are designing "layer
presets" for the gallery editor (a Polaroid card, a text line, a sticker, a vignette, applied to
gallery images across ~100 listings), and want each tool's answer to six questions:

1. Copy vs link: is a template copied into each image, or linked so later edits propagate?
2. Per-listing slots: can text or images be filled from each listing's data?
3. Placement across different base images: anchors, safe zones, per-mockup positions?
4. Bulk apply to existing listings: selected listings, one image position, or all images from one
   mockup?
5. Review before publishing: previews, contact sheets, approval?
6. Granularity: one image's layers, or a whole gallery recipe?

Method: vendor help centres, API references, changelogs and vendor-written app-store listings,
read 2026-12-12. Some help centres refused automated fetches (Adobe helpx, Canva help, Placeit
help, Amazon Seller Central, Printful's help centre directly, the Etsy Seller Handbook). Claims from
those rely on the vendor's own search-result snippet and are marked **(snippet)**. Printful's help
centre was read through the r.jina.ai reader proxy, and Printify and Gooten help articles through
their public Zendesk article API; the citations below are the normal article URLs. Anything
inferred rather than read is marked **(inferred)**.

## Summary

**Copy is the norm; links are rare.** Almost every tool that writes pixels writes a copy:
Printify and Printful templates, Gelato templates, Photoroom batch, Evlista overlays, Vela photo
replace, Shopify watermark apps, and every render API. Printful states it outright: product
templates "aren't synced" with products made from them. The only live links are where the tool also
owns the final display: Shopify badge apps draw the badge over the photo on the storefront, Kittl
re-renders mockups attached to an artboard, Photoshop updates every instance of a Smart Object, and
Sellbrite pulls listing images from product images (but you still republish). The copy tools make
the copy safe in other ways: version pinning (Bannerbear), backups and one-click revert (Evlista,
RD Watermark, Hextom), or re-applying a profile on purpose (Vela).

**Slots come from template APIs, not Etsy tools.** No Etsy bulk tool documents merge fields in
images. Canva Bulk create, Photoshop variables, Bannerbear, Placid, Templated.io, RenderForm,
Photoroom's templating API and Dynamic Mockups' text layers all expose named layers whose text,
image, colour or visibility is overridden per render. Values left out keep the template default.
The Shopify badge apps use a small fixed vocabulary of tokens (`{SAVE_PERCENT}`, `{STOCK}`,
`{PRICE}`).

**Placement is solved per base image, not per overlay.** POD and mockup tools store a print area
or placement preset on each mockup template, then fit the design into it (`contain`/`cover`/
`stretch`, Photoshop's Fit/Fill/Conform) and allow a per-mockup nudge (Kittl, Dynamic Mockups batch
mode, Photoroom batch). Only Bannerbear offers automatic face or subject detection, at a credit per
layer. No Etsy tool documents how an overlay avoids the product.

**Bulk targeting is usually by position, and that is the weak spot.** Vela replaces photos only
"if they are in the same position across multiple listings". Evlista adds overlays to selected
images and markets removal "even if they aren't in the same photo slot". The Etsy API itself lets
you write any rank with `overwrite`. Nobody targets "every image rendered from mockup X", although
Gelato's CSV mockup update and Dynamic Mockups' collections come close for POD.

**Review is a staging step plus undo.** Vela stages edits until "Sync Updates"; Evlista previews
the edit on every selected listing before publishing; Dynamic Mockups says to "review all
variations" before spending credits; Printful, Gooten and Merch Titans push Etsy drafts. Sellers
report the failure mode when it's missing: a Vela bulk edit "immediately applied to over 80" live
products and removed photos.

**Granularity: presets are one image; galleries are a separate recipe.** Every overlay template
covers one image. Gallery recipes live elsewhere: Printify's ordered mockup selection per colour
group, Printful's main plus additional mockups, Gelato templates that carry the mockup set, and
Merch Titans duplicating a source product's mockups.

### Recommendations for our six questions

1. **Copy vs link: link, with per-image overrides and an explicit "update" step.** Store a
   preset reference plus override fields in `listing.yaml`, and let the deterministic renderer
   compose it. We own the renderer the way Shopify badge apps own the storefront, so the usual reason
   for copying doesn't apply to us. To avoid surprise edits on live listings, a preset edit
   marks the affected renders stale and queues them for review instead of pushing them. Keep a
   preset revision in the overlay hash, the way Bannerbear pins template versions, so a render
   records exactly what produced it.
2. **Slots: yes, a small fixed set of named bindings with defaults.** Text bindings such as
   design name, colour or a fixed string, and image bindings such as "this listing's design" or a
   chosen photo. An unbound or empty slot falls back to the preset's default, as in Canva, Placid
   and Photoroom. Start with a short list of tokens like DECO's rather than an expression
   language.
3. **Placement: store anchor and safe zone on the mockup template, not on the preset.** Presets
   place layers relative to a named anchor (corner, or "outside the print area"), and each mockup
   template defines where its safe zone and print area are. That matches print-area presets in
   POD tools and Dynamic Mockups. Allow a per-image nudge that survives preset updates. Skip
   automatic subject detection for now; only Bannerbear has it, and it's paid per layer.
4. **Bulk apply: target by mockup template first, position second.** "Every image rendered from
   the flat-lay template" is something no tool we found offers, and it fits our data because we
   know each image's mockup. Also support "image at position N" (Vela's model) and "last image"
   (Evlista's infographic case) across selected listings.
5. **Review: a contact sheet of every affected image before anything reaches Etsy,** then push
   with `uploadListingImage` at the same `rank` with `overwrite: true`. Keep the previous file so
   a bulk revert is one action (Evlista's Magic Revert, RD Watermark's restore). Etsy keeps a copy
   of deleted images server-side, which helps but shouldn't be the only backup.
6. **Granularity: preset = one image's layers; a gallery recipe is a separate, optional object**
   that lists which mockup goes in which position and which preset each image gets. Don't merge
   the two: every tool keeps them apart, and a recipe can reference presets later.

Also: keep the first image free of overlays by default. Etsy requires at least one unedited photo of
the real item ([Etsy help](https://help.etsy.com/hc/articles/115015663347)). A Seller Handbook
article reportedly advises against text overlays on the first photo, but it wasn't readable
(unverified). Amazon and eBay restrict overlays most on the main image.

## Comparison

"Copy" means the overlay is written into a new image file; "link" means later template edits
change the result without re-applying.

| Tool | 1. Copy vs link | 2. Slots / variables | 3. Placement on different bases | 4. Bulk apply to existing | 5. Review before publish | 6. Granularity |
|---|---|---|---|---|---|---|
| Etsy Shop Manager | n/a (no overlays) | No | No | No photo bulk edit | No | One photo, saved adjustment filter |
| Etsy Open API | Copy (upload) | n/a | n/a | Any rank, `overwrite` | n/a | One image |
| Vela | Copy; profiles re-applied by hand | No | No | Replace at same position only | Apply then Sync, no visual preview | One image |
| Evlista | Copy, backups + Magic Revert | Unknown | Unknown | Selected images; "last image" insert | Preview on all selected | One edit |
| Sellbrite | Link (product images), republish | No | No | CSV/ZIP of image URLs | Republish step | Product's image set |
| Listing Mirror | Link until per-listing image edit | No | No | Image Edit spreadsheet | Unknown | Per listing |
| Printify | Copy; templates can't be edited | No (per product) | Print-area placeholder, x/y/scale | Per product; API mockup selection | Pick and order mockups per colour | Ordered gallery per colour group |
| Printful | Copy; templates "aren't synced" | No | Placement area per file | No documented bulk | Main + additional mockups; Etsy drafts | Main + additional mockups |
| Gelato | Copy, "cannot be undone" | CSV title, print file; named image placeholders | Named layers, slice/meet fit | CSV: copy one product's mockups to many | Pick mockups; `publishProduct:false` | Template carries mockup set |
| Gooten | Copy (duplicate) | No | Per SKU | Unknown | Remove mockups; draft push | Per product |
| Merch Titans | Copy of a source product | Spreadsheet title, tags, price | Top or centred | Every design × every product | Etsy draft option | Source product's mockups |
| Dynamic Mockups | Template defaults; renders are copies | Per smart object design, colour; text layers (beta) | Print-area presets, fit modes, per-mockup nudge | Batch API, collections | Batch-mode preview; "review before spending" | Collection of templates |
| Kittl | Link (artboard → mockups) on canvas | Unknown | Per-mockup position | Design on all mockups | Per-mockup editor | Artboard drives many mockups |
| Placeit | Copy | Unknown | Unknown | Unknown | Unknown | One mockup |
| Smartmockups / Canva | Copy | Unknown | Fill, Fit, Smart Crop | Old Collections bulk (closed) | Unknown | Collection (old) |
| Photoshop variables | Smart Object instances linked; exports copied | Text, pixel, visibility variables from CSV | Fit/Fill/As Is/Conform + alignment | Data sets → files | Preview per data set | One document |
| Canva Bulk create | Copy (inferred) | Text and image fields from CSV/Sheets | Frame/grid placeholder | Up to 300 rows | Preview (no edits) | One design |
| Bannerbear | Copy, version-pinnable; unpinned Instant URLs follow edits (inferred) | Text, colour, image, hide, position | cover/contain, crop, face/subject detect | Batch of 100 | Read-only preview session | Template; legacy template sets |
| Placid | Copy; Airtable re-render needs fields emptied | Text, colour, image, hide, position | Cover/Contain/Width/Height + anchor | Via Airtable | Airtable test mode | Template; collections group only |
| Templated.io | Copy | Text, image, colour, hide, position | object_fit, position, crop | Multi-template call; CSV | Structure validation | Multi-template render |
| RenderForm | Copy; cache invalidated on template edit | Text, colour, image src, position, opacity | cover/contain; per-size layouts | Sheets/CSV rows | Data-mapping preview | One size per render |
| Photoroom batch / API | Copy | API: text, colour, image per layer ID | Per-image override; alignment, margins | Batch apply to all images | Per-image open before export | One template |
| Shopify badge apps (DECO, Lably, Overlay) | Link (storefront rule) | Tokens: discount %, stock, price, metafields | Manual or auto position | By collection, tag, condition | Live preview (Overlay app) | Per product display |
| Shopify watermark / bulk edit (RD Watermark, Hextom) | Copy, with backup and restore | Unknown | Unknown | Selected products, collections, auto on new | Preview profile on a real photo; AI-prepared review | Per image |

## Per-tool findings

### Etsy-focused tools

**Etsy Shop Manager (native).**

- Bulk editing covers titles, tags, descriptions, prices, custom options, production partners,
  renewal, processing and delivery profiles. Photos are not on the list
  ([Etsy help](https://help.etsy.com/hc/en-in/articles/360000337307-Can-I-Create-or-Edit-Multiple-Listings-at-Once)).
- The photo editor works on one image: crop, rotate, brightness, contrast, saturation, sharpness.
  Adjustments can be saved as a reusable "custom photo filter". There are no text, overlay or
  watermark tools
  ([Etsy help](https://help.etsy.com/hc/en-us/articles/360016260113-How-to-Edit-Your-Listing-Photos)).
- Etsy requires at least one unedited photo of the real item; it can still be cropped, resized or
  watermarked. Thumbnails need enough border to crop to square, portrait and landscape
  ([Etsy help](https://help.etsy.com/hc/articles/115015663347)).

**Etsy Open API v3** (read from Etsy's API spec through the Etsy Open API connector, because the
reference page at developers.etsy.com renders with JavaScript).

- `uploadListingImage` (`POST /v3/application/shops/{shop_id}/listings/{listing_id}/images`) takes
  `image` or `listing_image_id`, `rank` ("rank 1 images appearing in the left-most position"),
  `overwrite` ("replaces the existing image at a given rank"), `is_watermarked` and `alt_text`. It
  needs `listings_w`.
- `deleteListingImage` keeps "a copy of the file … on our servers", so a deleted image can be
  re-attached by its ID.
- There's no dedicated reorder endpoint. Re-posting a `listing_image_id` with a new rank looks like
  the way to reorder (inferred).

**Vela.**

- Photos and videos are bulk-editable: "Add, remove, or replace media files"
  ([Vela help](https://help.getvela.com/en/articles/10625133-what-can-i-bulk-edit)).
- Bulk replace works by position: you can "replace photos in bulk if they are in the same position
  across multiple listings", then Apply, then "Sync Updates" pushes to the shop
  ([Vela help](https://help.getvela.com/en/articles/10625124-how-to-make-changes-to-listing-photos-in-bulk)).
- Photo order is changed per listing by drag and drop
  ([Vela help](https://help.getvela.com/en/articles/10625120-photo-order)).
- Profiles are re-applied by hand and overwrite manual changes: "if you edit and reapply the
  profile, it will overwrite any manual changes." The examples are pricing, tags and variations,
  not photos ([Vela help](https://help.getvela.com/en/articles/10625087-does-applying-a-profile-overwrite-my-listing-data)).
- Paid: Lite ($19.95/mo) has an "AI photo studio" for backgrounds; Plus ($29.95/mo) adds advanced
  photo studio features. No watermark or overlay tool is listed
  ([Shopify App Store](https://apps.shopify.com/vela)).

**Evlista** (the closest Etsy match).

- "Make the edit to one listing image, and then Evlista will apply the edit to the rest of your
  images selected", under the heading "Add sale overlays to listing images in bulk"
  ([evlista.com](https://evlista.com/)).
- Preview: "You'll see how the edit impacts all the selected listings", then one-click publish
  ([evlista.com](https://evlista.com/)).
- "Magic Revert" removes "the overlays on all your images", and Evlista "automatically saves
  backups when making variation and photo edits" ([evlista.com](https://evlista.com/)). So overlays
  are baked in and undone from backups (inferred).
- Positions: "Add a common infographic as the last image across all of your Etsy listings"
  ([evlista.com](https://evlista.com/)); "Remove photos in bulk, even if they aren't in the same
  photo slot across listings" ([features](https://evlista.com/feature)).
- The editor is "Photoshop-style" with cropping, sale banners, logos, image and text overlays
  ([features](https://evlista.com/feature)).
- Paid: Basic ($12.95/mo) for bulk photo add, replace, delete; Pro ($19.95/mo) for Magic Revert
  ([evlista.com](https://evlista.com/)). More than 500 listings with photo uploads "may result in
  slower update performance" ([features](https://evlista.com/feature)).
- Unknown: variables, placement across different photos, saved templates.

**Sellbrite.**

- "Listing images are pulled from your product images." Product edits sync to linked listings, but
  "you'll need to republish those listings"
  ([Sellbrite support](https://support.sellbrite.com/en/articles/3367269-how-to-update-listing-images)).
- Bulk image updates by CSV of image URLs or a ZIP, not on Sellbrite for Shopify plans
  ([Sellbrite help](https://intercom.help/sellbrite/en/articles/6210104-how-to-update-your-product-images)).
- No editing or overlay tools documented.

**Listing Mirror.** Images are edited per listing, or in bulk through an "Image Edit" spreadsheet
template. "Adding images here will remove the sync between the Product Catalog and the Market
Listing"; the Product Edit template keeps the link
([Listing Mirror](https://success.listingmirror.com/article/18-view-and-edit-marketplace-listings)).

**Crosslist and Vendoo.** Crosslist's photo editor has background removal and watermarking, but the
page doesn't say it works in bulk ([Crosslist](https://crosslist.com/features/ai-photo-editor)),
and its bulk actions don't cover photos ([Crosslist](https://crosslist.com/features/bulk-actions)).
Vendoo edits photos within one item only
([Vendoo help](https://help.vendoo.co/en/articles/8011114-photo-editing-tools-background-remover-by-photoroom)).

Nothing about bulk image editing turned up on vendor pages for List Perfectly, Nembol or
Craftybase.

### Print-on-demand platforms

**Printify.**

- Artwork templates are saved layouts of images and text for a product's canvas. They "cannot be
  edited once saved"; you save a new one
  ([Printify help](https://help.printify.com/hc/en-us/articles/12569666466577)).
- Duplicate copies variants, pricing, descriptions, mockups and provider into a new product
  ([Printify help](https://help.printify.com/hc/en-us/articles/4483625856017)).
- Existing products get new images when republished with "Mockups" ticked
  ([Printify help](https://help.printify.com/hc/en-us/articles/4483630354961)); selective
  publishing syncs only the ticked details, for one or many products
  ([Printify help](https://help.printify.com/hc/en-us/articles/4483629961489)).
- Placement: the design sits in a print-area placeholder with x/y (0–1), scale relative to the
  placeholder width, and angle. Mockups are generated per variant and position, read-only in the
  API. `PATCH /products/{id}/mockup-selection.json` sets groups of variant IDs with ordered
  generated or uploaded mockup IDs ([Printify API](https://developers.printify.com/)).
- Mockup Library: mockups are "added in the order you select them", up to the listing maximum, in
  a separate set per colour group with a main mockup per colour
  ([Printify help](https://help.printify.com/hc/en-us/articles/24481539677201)).
- Custom backgrounds can be uploaded per mockup view for some white-background styles
  ([Printify help](https://help.printify.com/hc/en-us/articles/14903997965713)); custom uploaded
  mockups are flat images attached to a variant
  ([Printify help](https://help.printify.com/hc/en-us/articles/26783210004113)).
- "Update from Etsy" pulls titles and tags back, never images
  ([Printify help](https://help.printify.com/hc/en-us/articles/51912417281553)).

**Printful.**

- Product templates hold product type, print file and colour, and "aren't synced": editing a
  template doesn't update published products, and edits made while publishing don't flow back. By
  default the template is deleted after publishing
  ([Printful help](https://help.printful.com/hc/en-us/articles/50263591495185)).
- Refreshing an existing product: Edit → Change print file → mockups, with "Published updated
  mockups" on ([Printful help](https://help.printful.com/hc/en-us/articles/50264206166417)).
- At the Mockups step you pick a main style, star the main image, and add "Additional" styles. A
  template's mockup preview can't be changed
  ([Printful help](https://help.printful.com/hc/en-us/articles/50264186389393)). Etsy products
  arrive as drafts ([Printful help](https://help.printful.com/hc/en-us/articles/50262382828433)).
- The Mockup Generator API places files by placement area (width, height, top, left) and accepts a
  `product_template_id` instead of files ([Printful API](https://developers.printful.com/docs/)).
- The Custom Mockup Maker's reusable "Scenes" are being phased out for AI mockups
  ([Printful help](https://help.printful.com/hc/en-us/articles/50266361810577)).
- No bulk mockup apply is documented (inferred from help-centre searches).

**Gelato.**

- A template holds "variants, mockups, details, and pricing"
  ([Gelato support](https://support.gelato.com/en/articles/8996064-creating-products-via-api-from-template)).
- CSV "Create Products from Template" applies its settings and mockups to every new product, with
  columns for title, description, print file URL and "Should Publish Images?". It "cannot be
  undone" ([Gelato support](https://support.gelato.com/en/articles/10506835-how-to-create-products-in-bulk-using-templates)).
- The API fills `imagePlaceholders` matched by layer name, with fit method `slice` or `meet`, and
  `publishProduct:false` holds a product for review
  ([Gelato API](https://dashboard.gelato.com/docs/ecommerce/products/create-from-template/)).
- "Update Product Mockups": a CSV maps many product IDs to one reference product so all get its
  mockups ([Gelato support](https://support.gelato.com/en/articles/10615769-bulk-update-product-designs-and-mockups)).
- On Etsy you choose up to 10 mockups including the primary; Gelato only generates mockups for the
  main colour ([Gelato support](https://support.gelato.com/en/articles/8996464-how-can-i-add-mockups-to-my-products-on-etsy)).
- Mockup Studio is Gelato+/Gold only ([Gelato](https://www.gelato.com/mockup-generator)).

**Gooten.** Duplicate copies SKUs, artwork and mockups into a draft; on the Mock-ups page you
remove mockups you don't want and can push to Etsy as a draft
([Gooten help](https://help.gooten.com/hc/en-us/articles/360047286452)). Artwork is placed per SKU,
with a "Bulk Upload Artwork" button
([Gooten help](https://help.gooten.com/hc/en-us/articles/360047285972)).

**Merch Titans.** For Printful it duplicates a store product, swaps in the new design and keeps
"the product's chosen mockups"; placement is "Top of the print area" or "Centred"
([docs](https://merchtitans.com/docs/printful)). For Printify designs are always centred and
scaled to fit, with an Etsy draft option ([docs](https://merchtitans.com/docs/printify)).

Teelaunch's knowledge base ([support](https://support.teelaunch.com/portal/en/kb/)) and Flying
Upload ([site](https://flyingupload.com)) document nothing about mockups or templates.

### Mockup tools

**Dynamic Mockups.**

- Placements you leave out of an API call come from the template's editor settings: "Set the
  Adjustments in the web application's editor to change the default values"
  ([Render API](https://docs.dynamicmockups.com/api-reference/render-api)).
- Each smart object takes a design, a hex colour, a pattern, blend mode and adjustments. `fit` is
  `stretch`, `contain` or `cover`, or a `print_area_preset_uuid` positions the design for you.
  `text_layers` (beta) set text, font, size and colour
  ([Render API](https://docs.dynamicmockups.com/api-reference/render-api)).
- `POST /renders/batch` takes an array of renders with per-render success or failure
  ([Batch API](https://docs.dynamicmockups.com/api-reference/batch-render-mockups-api)). A
  Collection groups templates and "keeps artwork and color mappings consistent"
  ([API guide](https://help.dynamicmockups.com/en/articles/13251427-dynamic-mockups-api-complete-guide)).
- Web Batch mode applies artwork to all selected templates, lets you move or resize per mockup,
  and advises "Review all variations to ensure quality before spending credits"
  ([help](https://help.dynamicmockups.com/en/articles/13251253-bulk-export-and-download-guide-web-app)).
- The Etsy integration says "Preview all mockups before syncing to Etsy"
  ([help](https://help.dynamicmockups.com/en/articles/13251314-etsy-integration-guide)); uploading to
  an active listing makes images live at once
  ([tutorial](https://docs.dynamicmockups.com/knowledge-base/tutorials/integrate-using-etsy)).
- Paid: one credit per downloaded mockup.

**Kittl.**

- On the canvas, a mockup added with an artboard selected is "linked to the selected artboard",
  and "when you update your artboard design, every attached mockup refreshes in real time." Each
  mockup keeps its own position ([Kittl help](https://help.kittl.com/editing-and-design/mockup-generator)).
- In the dashboard Mockup Studio "Your design is applied across every mockup"; the per-mockup
  editor's "Changes you make here only apply to this mockup". Premium mockups need a paid plan
  ([Kittl help](https://help.kittl.com/editing-and-design/create-mockups-from-your-dashboard)).

**Smartmockups / Canva.** The old Smartmockups placed one upload "on every mockup you've saved in
Your Collections" as a PRO feature; the page is now gone
([Smartmockups help](https://smartmockups.helpscoutdocs.com/article/69-bulk-download), snippet). In
Canva, mockups offer Fill, Fit or Smart Crop
([help](https://smartmockups.helpscoutdocs.com/article/80-smartmockups-in-canva), snippet), and
custom mockups need a paid plan ([Canva help](https://www.canva.com/help/mockup-design/), snippet).

**Placeit.** Each download is a generated image; changing colour or design means generating and
paying again
([Placeit help](https://help.placeit.net/hc/en-us/articles/37882558377369-Am-I-going-to-be-able-to-edit-my-mockup-after-I-complete-the-download),
snippet). No bulk feature documented.

**Mediamodifier.** One image fills every duplicated placeholder in a mockup
([blog](https://mediamodifier.com/blog/duplicate-mockup-placeholder)); the API is described as a
"programmable or bulk mockup generator" ([API page](https://mediamodifier.com/mockup-api), snippet).

**Photoshop variables, data sets and Smart Objects.**

- Editing a Smart Object's contents updates every instance in the document
  ([Adobe help](https://helpx.adobe.com/photoshop/desktop/create-manage-layers/smart-objects/edit-the-contents-of-a-smart-object.html),
  snippet); linked Smart Objects refresh with Update All Modified Content
  ([Adobe help](https://helpx.adobe.com/photoshop/desktop/create-manage-layers/smart-objects/update-linked-smart-objects.html),
  snippet).
- Variables are Visibility, Pixel Replacement and Text Replacement, filled from data sets made in
  Photoshop or imported from CSV/TSV. Pixel Replacement uses Fit, Fill, As Is or Conform plus an
  alignment point; each data set can be previewed
  ([Adobe help](https://helpx.adobe.com/photoshop/desktop/automate-tasks/data-driven-graphics/create-data-driven-graphics.html),
  snippet).
- Export writes one PSD per data set; other formats need a second Batch pass, and applying data
  sets across 100 documents needs scripts
  ([Adobe Community](https://community.adobe.com/t5/photoshop-ecosystem-discussions/how-to-apply-data-sets-to-100-documents/td-p/15025966)).

### Template render APIs

**Canva Bulk create and Autofill API.**

- Bulk create connects text and images to data fields (up to 150) from CSV/XLSX or Canva Sheets,
  up to 300 rows, producing one multi-page design or one design per row. Preview exists but you
  can't edit in it. Paid plans only
  ([Canva help](https://www.canva.com/help/bulk-create/), snippet).
- Brand Template edits go live after republishing, then you generate again
  ([Canva help](https://www.canva.com/help/create-on-brand-designs/), snippet).
- The Autofill API creates new designs from a brand template; omitted fields keep the template
  default; image fields take uploaded asset IDs
  ([Canva Connect](https://www.canva.dev/docs/connect/autofill-guide/)).

**Bannerbear.**

- Renders can target "a specific template version number"
  ([API reference](https://developers.bannerbear.com/)), so "a design change does not alter what an
  existing integration produces" ([product page](https://www.bannerbear.com/v5/products/image-api/)).
  Every save creates a version you can restore
  ([help](https://bannerbear.com/help/articles/88-restore-a-template-to-an-older-version)).
- Instant URLs render on request; their `template_version` is "the pinned template version, or null
  for latest" ([API reference](https://developers.bannerbear.com/)), so an unpinned one follows
  template edits (inferred).
- Per-render modifications: text, colour, font, `hidden`, position, size, rotation, opacity;
  image `background-size` cover/contain, `background-position`, `background-crop`, and `ai-detect`
  face or subject with focus, zoom, fallback and anchor options. `text-fit` auto-sizes text
  ([API reference](https://developers.bannerbear.com/)). AI detect costs a credit per layer
  ([product page](https://www.bannerbear.com/v5/products/image-api/)).
- `POST /v5/batches` takes up to 100 payloads, API only
  ([help](https://www.bannerbear.com/v5/help/articles/621-how-to-create-a-batch-of-images/)).
  Older "Template Sets" send one payload to several templates and return a Collection
  ([help](https://www.bannerbear.com/help/articles/158-what-is-a-collection/)).

**Placid.**

- Every layer takes `hide`, opacity, rotation, absolute or relative position, width and height;
  text and picture layers add content and colour; anything unspecified keeps the template default
  ([Placid docs](https://placid.app/docs/2.0/rest/layers)).
- Image fit is Cover, Contain, Width or Height with a position anchor
  ([Placid help](https://placid.app/help/add-and-edit-images-in-your-template)).
- The Airtable integration only fills empty fields, so regenerating means deleting the old images;
  test mode previews without spending credits
  ([Placid help](https://placid.app/help/airtable-setup-guide)).
- Collections only group templates ([Placid docs](https://placid.app/docs/2.0/rest/collections)).

**Templated.io.** Overrides cover text, image URL, colour, hide, position, size, rotation and flips,
with `object_fit`, `object_position` and percentage crops; one call can render several templates
([docs](https://templated.io/docs/renders/create/)). CSV/XLSX generation uses
`{layer}_{property}` columns
([changelog](https://templated.io/changelog/spreadsheet-generation-is-here-barchart/)).

**RenderForm.** Identical requests return cached renders; "Editing the template invalidates its
cached renders immediately" ([docs](https://renderform.io/docs/api/render-image)). Overrides are
`componentId.property` keys for position, size, opacity, text, colour and image source; images fit
`cover` or `contain` ([docs](https://renderform.io/docs/general/template-properties)). Templates can
hold up to 20 sizes with per-size layouts and hideable components
([docs](https://renderform.io/docs/general/template-sizes)). The spreadsheet plugin previews data
mapped to the template before rendering
([blog](https://renderform.io/blog/posts/how-to-generate-many-images-with-different-text)).

### Marketplace image and badge tools

**Shopify badge apps.**

- DECO: a badge is "any graphic element laid INSIDE/OUTSIDE OF AN IMAGE", shown by targeting
  conditions ([DECO docs](https://deco-product-labels-and-badges-1.gitbook.io/deco-guidelines/our-features/deco-product-badges.md)).
  Dynamic tokens include `{SAVE_PERCENT}`, `{STOCK}`, `{PRICE}`, `{DAYS_SINCE_RELEASE}` and
  metafields, some on the Growth plan
  ([DECO docs](https://deco-product-labels-and-badges-1.gitbook.io/deco-guidelines/our-special-features/add-dynamic-content-for-badges.md)).
  Manual or auto position; targeting by variant, collection, discount, language, customer tag
  ([App Store](https://apps.shopify.com/product-labels)).
- Lably: rule-based badges by stock, discount range and metafields, with scheduling
  ([App Store](https://apps.shopify.com/lably)).
- Overlay Product Image Or Text: "your originals stay untouched and feed-safe"; live price,
  discount and stock text; targeting by product, collection, tag or rule; live preview
  ([App Store](https://apps.shopify.com/overlay)).

**Shopify image editors.** RD Watermark: "Originals are backed up before every apply, so you can
restore them in bulk", reusable profiles previewed on a real photo, auto-apply to new products by
collection or tag ([App Store](https://apps.shopify.com/rd-watermark)). Hextom Bulk Image Edit:
frame and watermark in bulk, revert on the free plan, backups kept 30–180 days by plan, an AI
assistant "prepares a bulk image edit for merchant review"
([App Store](https://apps.shopify.com/bulk-image-edit)).

**Photoroom.** Batch images "aren't stored as designs"
([help](https://help.photoroom.com/en/articles/11784338-what-is-the-batch-feature)); a logo added
while editing a batch can be applied to all images
([help](https://help.photoroom.com/en/articles/11930128-add-a-logo-to-a-batch-of-images)), and any
single image can be opened for its own edits. Export needs a paid plan. The templating API (in
preview) takes a `templateId` and per-layer overrides by layer ID for text, colours, image URL,
alignment and margins, up to 10 replaceable images
([API docs](https://docs.photoroom.com/image-editing-api-plus-plan/alpha-templating-mode)).

**Marketplace rules.**

- eBay bans "Photos with added borders", "Photos with added text, artwork or marketing material"
  and "Watermarks of any type"
  ([eBay picture policy](https://www.ebay.com/help/policies/listing-policies/picture-policy?id=4370)).
- An Amazon moderator says MAIN images "must not include text… logos, borders, colour blocks,
  watermarks or other graphics"
  ([Seller Forums](https://sellercentral.amazon.com/seller-forums/discussions/t/99a0dc92-15dc-492a-b24e-f327f4c28dd5)).
  Amazon's own help pages weren't readable.

## Patterns worth copying

- **Template defaults plus per-render overrides; omitted fields fall back.** Canva Autofill,
  Placid, Dynamic Mockups and Photoroom all work this way. It maps directly onto a preset plus a
  per-image override record.
- **Version pinning.** Bannerbear lets a caller pin a template version so edits don't silently
  change output, and keeps restorable versions. For us: a preset revision in the hash, and an
  explicit "update these images to the new revision" step.
- **Placement lives on the base image.** Print-area presets (Dynamic Mockups, Printify
  placeholders, Gelato named layers) mean the overlay or design doesn't need to know the photo.
- **Shared settings with per-item exceptions.** Kittl's dashboard ("Changes you make here only
  apply to this mockup") and Photoroom batch both apply to all, then allow one-off edits.
- **Stage, preview, then publish, with a bulk revert.** Vela's Apply then Sync, Evlista's preview
  and Magic Revert, RD Watermark's backups, and draft pushes in Printful, Gooten and Merch Titans.
- **Copy one gallery recipe to many products.** Gelato's reference-product CSV and Merch Titans'
  source product show that sellers think of "the gallery from product X" as a reusable unit.
- **Tokens from listing data.** DECO's short list of named tokens covers most badge text without
  an expression language.

## Pitfalls sellers and vendors report

- **Bulk edits that go live immediately.** A Vela reviewer reports a bulk edit "immediately
  applied to over 80" live products and removed photos with no warning
  ([Shopify App Store reviews](https://apps.shopify.com/vela/reviews)). Dynamic Mockups also makes
  images live at once on active listings
  ([tutorial](https://docs.dynamicmockups.com/knowledge-base/tutorials/integrate-using-etsy)).
- **Republishing overwrites channel-side photos.** Printify: republishing after design or variant
  changes overwrites the whole product, including custom photos added on the channel, unless you
  publish selectively ([Printify help](https://help.printify.com/hc/en-us/articles/4483630521105));
  a new colour published without "Mockups" goes live with no image
  ([Printify help](https://help.printify.com/hc/en-us/articles/4483629961489)).
- **Old mockups pile up.** Some Printful integrations add new mockups without removing old ones;
  the workaround is to save as template, delete and republish
  ([Printful help](https://help.printful.com/hc/en-us/articles/50264186389393)).
- **Editing one listing breaks the link.** Listing Mirror: adding images per listing removes the
  catalog sync
  ([Listing Mirror](https://success.listingmirror.com/article/18-view-and-edit-marketplace-listings)).
- **Re-applying a template wipes manual changes.** Vela profiles "overwrite any manual changes"
  ([Vela help](https://help.getvela.com/en/articles/10625087-does-applying-a-profile-overwrite-my-listing-data)).
  This argues for per-image overrides that survive a preset update.
- **Position-only targeting.** Vela can only replace photos in the same slot across listings
  ([Vela help](https://help.getvela.com/en/articles/10625124-how-to-make-changes-to-listing-photos-in-bulk)).
- **Fit modes crop.** Photoshop users report Fill crops when proportions differ, and Clip to
  Bounding Box deletes pixels outside the frame
  ([Adobe Community](https://community.adobe.com/t5/photoshop-ecosystem-discussions/photoshop-cropping-variable-images/m-p/13612009)).
- **Shared links change every instance.** Photoshop's Relink To File changes all instances with the
  same path, not just the selected one
  ([Adobe Community](https://community.adobe.com/t5/photoshop-ecosystem-bugs/p-smartobject-relink-to-affects-all-same-path-instances-instead-of-just-the-selected-layer-instance/idc-p/14674660),
  thread title only). The same risk applies to a linked preset without per-image overrides.
- **Regeneration needs manual clearing.** Placid's Airtable flow only fills empty fields, so to
  re-render you delete old images first
  ([Placid help](https://placid.app/help/airtable-setup-guide)).

## Not verified

- Etsy Seller Handbook advice on text overlays on the first photo (page returned 403).
- Amazon's official image policy pages (JavaScript-only); only a moderator forum post was read.
- Whether Bannerbear Instant URLs or RenderForm signed URLs re-render after a template edit in
  practice; both are inferred from the docs.
- Evlista's placement behaviour across different base photos, and whether its overlays can be
  saved as templates.
- Printful's support.printful.com articles on custom mockup uploads, which search snippets show
  but which contradict help.printful.com.
- Teelaunch, Flying Upload, List Perfectly, Nembol and Craftybase: no vendor documentation found.
