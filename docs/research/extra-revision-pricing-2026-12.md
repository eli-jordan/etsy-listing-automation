# Extra revision pricing for custom pet designs

> **Decision, 2026-12-03.** The seller chose **USD 5.50** per extra revision, not the
> NOK 79 recommended below. The app quotes it to the buyer in US dollars ("$5.50")
> whatever the shop's currency, and each extra revision is paid by an Etsy custom order
> the seller creates in the conversation (priced in the shop's currency, about NOK 55,
> with free shipping). The setting is `custom_designs.extra_revision_price`
> (customizable designs design.md, *Revision limits*).

Research date: 2026-12-03. Purpose: pick a default "Extra revision price" for
Naturally Inked Studio's custom pet T-shirts, where the first three revisions
are free and every revision after that is paid through an Etsy custom order.

## Recommendation

- **Default: NOK 79 per extra revision.**
- **Sensible range: NOK 49–99.** Go below 49 and the fee no longer covers
  review time after Etsy's fees. Go above 99 and the fee costs more than a
  third of the shop's NOK 282 shirt, and more than the two pet-portrait Star
  Sellers charge.
- One fee per revision (one round of changes sent back as a new proof), not
  per individual change.

Why 79:

- It matches the two Star Seller pet-portrait shops found:
  LUFgifts charges USD 7.95 (NOK 78) per extra edit. PetStudioArtGifts charges
  USD 7.98 (NOK 79) for a design change and USD 4.99 (NOK 49) for a change after
  approval.
- It sits between the median of the pet or shirt specific shops with real
  sales (NOK 64, n=6) and the median of shops with over 1,000 sales (NOK 88,
  n=10). The median of all 25 data points is NOK 59, pulled down by many new,
  low-priced shops.
- It is 28% of the shop's current shirt price (NOK 282, all 82 active
  listings). Comparable sellers price one extra revision at 8–33% of their
  main item in 11 of 16 cases where both are known (median 25%).
- The shop gives three free revisions, where most comparable sellers give
  one or two. The fourth revision is rare, and the fee works as a mild stop
  rather than a profit line.

Net after Etsy fees: a NOK 79 custom order pays Etsy's listing fee (USD 0.20,
about NOK 2), the 6.5% transaction fee (about NOK 5) and payment processing
(a percentage plus a fixed fee; check Etsy's current Norwegian rate). That
leaves roughly NOK 65.

### Suggested wording

Buyer message, sent when a fourth or later change request arrives:

> Another revision costs NOK 79. I'll send you a custom order on Etsy to pay
> for it, and I'll start on the change as soon as it's paid.

Policy line for the listing description. Portrait and custom-shirt sellers
that limit revisions state the limit in the main listing's description,
usually in the "how it works" or proof section. Their add-on listings repeat
it. The big Star Seller shirt shops are the exception (see Findings).

> Your first 3 revisions are free (for example eye colour, markings, crop,
> text or colours). Each revision after that costs NOK 79, paid through an
> Etsy custom order. A different photo or a brand-new design counts as a new
> order.

If the listing advertises two free revisions and the seller grants the third
as goodwill, change "3" to "2".

## Findings

### How sellers phrase the policy

- **Count, then examples.** Most state a number of free revisions (1, 2, 3 or
  "unlimited") and give two to five examples of what counts: colour, eye colour,
  fur markings, text or name, crop, small accessories.
- **What does not count.** Shops that charge for revisions also exclude a new
  photo, a new pose, a different concept or a full redesign. Some send these to
  a separate, higher price (PetStudioArtGifts "Design Change", MKArtistryCustom
  photo replacement USD 14, PethelangeloCo photo-change fee). Others treat them
  as a new order (WOWPopUpCards, a custom cat shirt shop with 6,869 sales).
- **Free count.** Among the data points that state it: 1 free (6 shops),
  2 free (5), 3 free (4: WandererIllustration, DreamframerArt,
  MeowHouseStudio, WOWPopUpCards), 4 rounds (LennieArifin), unlimited
  (PethelangeloCo, and many new shirt shops). Charging from the fourth
  revision is at the generous end.
- **Unit.** Most charge per revision or round. WandererIllustration sells
  changes in packs (USD 10 for 3 changes). MarinellaStudio and its copy
  MellaBellaStudioCo sell "up to 2 minor changes" for EUR 12 and EUR 10.
- **Message first.** Almost every add-on listing says "existing orders only"
  and asks the buyer to message before buying, so the seller can confirm the
  scope.
- **Star Seller shirt shops say nothing.** None of the 60 listings on page 1
  of a Star Seller search for "custom pet portrait shirt" states a revision
  limit or fee in its description. One (SotaSimple) warns that revisions may
  extend production time. The high-volume print-on-demand shirt shops keep
  revision terms out of the listing or handle them in messages.

### How sellers charge

- **Separate add-on listing**, bought once per revision (quantity) or with a
  variation for count or type: 21 of 25 data points. Examples: LUFgifts (1–4
  edits), FureverPetDesign (1–4 characters), PetStudioArtGifts (change type),
  todamtoom (agreed amount).
- **Fee stated in the description**, collected outside the listing: VienLuna,
  NathanEmbroidery, GoodBoyGoodsStudio (USD 5–15).
- **Custom order:** invisible to research. Etsy custom orders are private
  listings, so no public data exists. The add-on listing is the public
  equivalent. The shop's plan (a private custom order sent in Messages) gives
  the same result without a public add-on listing.

### Context: item prices

- **Star Seller custom pet portrait shirts** (page 1 of
  `q=custom pet portrait shirt&is_star_seller=true`, 60 listings, API base
  price): minimum NOK 69, lower quartile NOK 118, median NOK 144, upper
  quartile NOK 170, maximum NOK 463. Many of these shops run permanent
  sales, so list prices sit above what buyers pay.
- **Naturally Inked Studio:** all 82 active listings are NOK 282.
- **Comparable custom pet portraits** (digital or painted, from the shops in
  the table): USD 15–60, NOK 150–590.

NOK 79 is 28% of the shop's NOK 282 shirt and about 55% of the Star Seller
median shirt.

## Data points

Exchange rates: ECB reference rates via frankfurter.dev for 2026-12-02. 1 USD =
NOK 9.842, 1 EUR = NOK 10.684, 1 AUD = NOK 6.520, 1 ILS = NOK 3.015. Prices are
the listing's base price from the Etsy API (before any sale), except where the
note says the price came from a variation shown on etsy.com. Etsy shows
Norwegian buyers higher NOK figures than these because it adds VAT and its own
exchange margin. "Sales" and "Reviews" are the shop's totals from the API.
Star Seller status was checked on etsy.com only where noted.

| # | Listing | Shop (sales / reviews) | Price | NOK | Share of main item | Policy (paraphrased) | How they charge |
|---|---|---|---|---|---|---|---|
| 1 | [Additional Edits Request for Custom Home Pet Portrait](https://www.etsy.com/listing/4553480477) | LUFgifts (6,501 / 1,523), **Star Seller** | USD 7.95 per edit | 78 | 20% of USD 39.95 pet portrait | For adding or removing an element; message first and the team says how many edits to select | Add-on listing, variation 1–4 edits |
| 2 | [Add-ons: Design Change / Change After Approval](https://www.etsy.com/listing/4417136074) | PetStudioArtGifts (253 / 35), **Star Seller** | USD 7.98 design change; USD 4.99 change after approval (variations) | 79 / 49 | 53% / 33% of USD 14.99 | Design change means reworking composition, style or main elements; change after approval covers edits after approval or delivery | Add-on listing, variation by change type |
| 3 | [Additional Changes for Custom Family/Pet Portrait](https://www.etsy.com/listing/596306488) | WandererIllustration (1,668 / 396) | USD 10 per 3 changes | 98 (33 per change) | 33% of USD 30 | 3 free changes; extra changes in packs of 3 | Add-on listing, quantity |
| 4 | [Caricature Revision](https://www.etsy.com/listing/1876303878) | FureverPetDesign (9,961 / 2,374), no Star Seller badge seen | AUD 36 per character (variation 1–4) | 235 | 65–116% of AUD 31–55 | Revision orders only | Add-on listing, variation by characters; on 56% sale when seen |
| 5 | [Portrait Revision Add-On – 2 Minor Changes](https://www.etsy.com/listing/1485707726) | MarinellaStudio (4,276 / 545) | EUR 12 | 128 | 80% of EUR 15 | Up to 2 minor changes (clothing colour, hair, skin tone, small accessories, text); no new poses or people | Add-on listing |
| 6 | [Extra Revision - Dreamframer Art](https://www.etsy.com/listing/4427674080) | DreamframerArt (3,790 / 847) | USD 25.27 | 249 | 58% of USD 43.46 | 3 free revisions on the same reference image; a new reference image needs a paid revision | Add-on listing, quantity |
| 7 | [Portrait Revision Add-On](https://www.etsy.com/listing/4464057952) | ArtFurTraits (2,080 / 776) | ILS 60 | 181 | not comparable | Small edits after the final portrait: fur or eye colour, minor pose, text | Add-on listing |
| 8 | [Revision Policy and Photo Change Fees](https://www.etsy.com/listing/1835835460) | PethelangeloCo (20,724 / 5,461) | EUR 4.40 | 47 | 15% of EUR 28.39 | Unlimited revisions on the design; fee only for cropping or replacing the photo | Add-on listing |
| 9 | [Cat Shirt Personalized Embroidery Portrait](https://www.etsy.com/listing/4354632671) | VienLuna (10,955 / 1,870) | USD 10 outline / USD 15 full thread | 98 / 148 | 14% / 22% of USD 69.25 | Fee for changes after design proof approval | Fee stated in description |
| 10 | [Custom Embroidered T-shirt with Your Pet Face](https://www.etsy.com/listing/4454889173) | NathanEmbroidery (2,247 / 272) | USD 5 | 49 | 8% of USD 60.99 | Fee for changes after design completion | Fee stated in description |
| 11 | [TIPBOX, Extra Revision Request](https://www.etsy.com/listing/1525618017) | BCYGamePoster (2,333 / 832) | USD 4.50 | 44 | 14–30% of USD 15–33 | For revision requests or tips | Add-on listing |
| 12 | [Custom Portrait Revision, Extra Edit & Artist Tip](https://www.etsy.com/listing/4625054563) | todamtoom (483 / 179) | USD 5 base | 49 | 14% of USD 35 | Extra revisions or new details on an active or finished portrait | Add-on listing, variation by agreed amount |
| 13 | [Add-On: Extra Character or Extra Revision Round](https://www.etsy.com/listing/4615760768) | Hauntedsoulbooks (366 / 111) | USD 15 | 148 | 30% of USD 50 | Two rounds included; one more round per purchase | Add-on listing, variation |
| 14 | [Custom Artwork Additional Revision](https://www.etsy.com/listing/4541374882) | Yaseminnak (327 / 36) | USD 6 | 59 | n/a | 2 free revisions; one extra revision per purchase | Add-on listing, quantity |
| 15 | [Custom Pet Illustration Revision Add-On](https://www.etsy.com/listing/4579691216) | FinchCollective (260 / 20) | USD 36 | 354 | 61–82% of USD 44–59 | Message first; fee confirmed by scope | Add-on listing |
| 16 | [Custom Watercolor Portrait Revision](https://www.etsy.com/listing/4615827228) | BemamaStudio (356 / 18) | USD 3.53 | 35 | 15% of USD 22.90 | One revision included; each extra revision is this add-on | Add-on listing |
| 17 | [Extra Revision – Custom Portrait Add-on](https://www.etsy.com/listing/4465377061) | FromPhotoToArtStudio (15 / 8) | EUR 4 | 43 | 40% of EUR 9.95 | 2 revisions included; from the 3rd, one paid revision each | Add-on listing |
| 18 | [Extra Design Revision for 3D Glow Buddy Pets](https://www.etsy.com/listing/4590827730) | 3DPrintworldByBob (38 / 12) | USD 5 | 49 | n/a | 1 free revision on pet portrait orders; one more per purchase | Add-on listing |
| 19 | [Extra Revision for Custom Cat Portrait](https://www.etsy.com/listing/4607373085) | MeowHouseStudio (2 / 1) | USD 10 | 98 | n/a | 3 free revisions; small likeness, eye colour or marking changes; no new pose or cat | Add-on listing |
| 20 | [Custom Dog Portrait Digital Download](https://www.etsy.com/listing/4600681130) | GoodBoyGoodsStudio (0 / 0) | USD 5 per round | 49 | 20% of USD 25 | 2 rounds included; extra rounds USD 5 each | Fee stated in description |
| 21 | [Additional Design Edits – Custom Shirt Add-On](https://www.etsy.com/listing/4352653072) | ComfyBaeOfficial (1 / 0) | USD 4 | 39 | n/a | One free round on custom shirt orders; one extra edit per purchase | Add-on listing |
| 22 | [Extra Revision For Your Art Commission](https://www.etsy.com/listing/515813134) | EWACreations (107 / 25) | USD 20 | 197 | n/a | One more feedback round on a digital commission | Add-on listing |
| 23 | [Photo Replacement Add-On](https://www.etsy.com/listing/4449965754) | MKArtistryCustom (30 / 12) | USD 14 | 138 | n/a | Replacing a photo after work has started, pets or people | Add-on listing |
| 24 | [EXTRA REVISION for Custom Anime Portrait](https://www.etsy.com/listing/4483036181) | MyPrintableArtStudio (0 / 0) | USD 12 | 118 | n/a | One round of minor edits; no new photos, poses or concepts | Add-on listing |
| 25 | [One additional revision for a personalized artwork](https://www.etsy.com/listing/4591350577) | CamilleArtist (2 / 0) | EUR 5 | 53 | n/a | One round of minor revisions included; extra rounds bought before work starts | Add-on listing |

Policy-only data points (no fee price):

| Listing | Shop (sales) | Policy |
|---|---|---|
| [Custom Cat Shirt from Photo, Retro Cat Face Tee](https://www.etsy.com/listing/4626504002) | WOWPopUpCards (6,869) | 3 free proof revisions (crop, text, colours); a brand-new design is a new order |
| [Custom Pet Illustration (Digital)](https://www.etsy.com/listing/221449737) | LennieArifin (1,463) | Up to 4 rounds (sketch, then colour); further revisions may cost extra |
| [Custom Pet Face Portrait Crewneck Sweatshirt](https://www.etsy.com/listing/1327151949) | jasperandcostore (20,282) | Minor edits free; a different photo costs extra |
| [Custom Pet Portrait Digital File](https://www.etsy.com/listing/676262817) | shop 19375526 | Unlimited revisions free of charge |
| [Extra Revision, Digital Custom Portrait](https://www.etsy.com/listing/1384407217) | MyriadPortraits (237) | 1 free minor revision; bigger changes (new head, person, pet, background) paid; price options not shown on etsy.com when checked |

### Summary statistics (NOK per single revision)

Packs and per-change prices are converted to one revision. WandererIllustration
counts as NOK 33, PetStudioArtGifts as NOK 49 (change after approval) and
VienLuna as NOK 98.

| Set | n | Lower quartile | Median | Upper quartile | Range |
|---|---|---|---|---|---|
| All data points | 25 | 48 | 59 | 143 | 33–354 |
| Shops with 1,000+ sales (#1, 3–11) | 10 | 46 | 88 | 194 | 33–249 |
| Pet or shirt specific, with real sales (#1–4, 9, 10) | 6 | 45 | 64 | 132 | 33–235 |

## Method

1. Etsy Open API searches (`listings/active`, `sort_on=score`, first 100
   results each) for "extra revision", "additional revision", "revision add
   on", "additional changes custom portrait", "pet portrait extra revision",
   "portrait revision add on" and related phrases. Titles were filtered to
   revision, change or edit add-ons, and kept where the add-on serves custom
   portraits, pet art or custom shirts. Logo, invitation, interior and video
   add-ons were dropped.
2. API searches for custom pet portrait shirts and digital pet portraits
   (10 queries, 927 listings). Descriptions were scanned for revision terms
   to find policies and fees stated in the listing itself.
3. A Star Seller search on etsy.com in Chrome
   (`q=custom pet portrait shirt&is_star_seller=true`, page 1, 60 listings),
   then the API for each listing's description and shop. This gave the shirt
   price context and the finding that Star Seller shirt shops don't state
   revision terms.
4. Listing pages on etsy.com for four add-ons whose price depends on a
   variation (FureverPetDesign, LUFgifts, MyriadPortraits,
   PetStudioArtGifts). The Etsy API's inventory endpoint needs the shop
   owner's token, which was not used. Variation prices shown in NOK were
   converted back to the listing currency using that listing's displayed
   base price. These pages also showed the Star Seller badge.
5. Shop sales, review counts and the shops' main item prices from
   `listings/batch includes=Shop` and `shops/{id}/listings/active`.

Limits:

- Etsy custom orders are private, so shops that charge through them leave no
  public trace.
- The add-on listings have few favourites. The evidence is what sellers ask,
  not what buyers have paid.
- Several zero-sale shops (#19–21, 24, 25) use near-identical,
  template-like wording. They count in the full set but carry little weight.
  The recommendation leans on #1–10.
- Star Seller status was checked only for #1, #2 and #4.

Everything was read-only: GET calls through `etsy_api.py` without `--auth`,
and etsy.com pages read in Chrome without any clicks, messages, favourites or
purchases.
