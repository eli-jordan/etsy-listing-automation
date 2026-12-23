# Admin: shop

The Shop half of Admin edits `shop.yaml`: which Etsy and Printify shops are connected (read-only, with the commands that connect them), the shop currency, and the defaults every new listing takes (how items are made, who made them, production partner, shipping profile, renewal and more).

## Sub-features

- `admin-connections` shows the Etsy and Printify connections, or `Not connected` with the setup command.
- `admin-currency` changes the shop currency through a confirm dialog.
- `admin-defaults` edits the listing defaults, saving each field when it loses focus (the `How your items are made` choice saves on the click).
- `admin-lookups` loads the Etsy and Printify choices (production partner, print provider, shipping profile, return policy), with `Retry lookups` when they can't be reached.
- `admin-info` opens an `About <field>` note for a setting.

## How to get to it (user POV)

- Choose `Admin` in the sidebar footer, then the `Connected shops` or `Listing defaults` link under `Shop shop.yaml` (`/admin`, `/admin?section=defaults`).

## Driving it with verify.py

Preconditions:

- A fresh launch: `shop.yaml` has `shop_name: TakeAHikeTees`, currency NOK, `who_made: i_did`, `renewal: manual` and, in a `--fake` run, no shop ids. In a real run the live `shop.yaml` may already be set to Print on demand.
- Run the currency step last, or in its own run: it makes every listing's prices invalid for every later recipe, the CLI's `plan` and `apply` included.

- **Connections.** Run `verify.py browser goto /admin` and `verify.py browser wait --role heading --name "Connected shops"`. The rows `connection-etsy` and `connection-printify` (test ids) show the real shops in a real run, or `Not connected` with their setup commands in a `--fake` run.
- **How items are made.** Run `verify.py browser click --role link --name "Listing defaults"`. In radiogroup `How your items are made`, `Custom` is already checked and shows the selects `Who made it`, `When it was made` and `What it is`. Choose `Print on demand`: it saves on the click (status `Saved`), the three selects give way to a read-only `What Print on demand sets`, and `etsy.listing_defaults.who_made` becomes `someone_else` in `shop.yaml`.
- **Renewal.** Run `verify.py browser select --label Renewal --exact --option Automatic`, then `verify.py browser press Tab`. `etsy.listing_defaults.renewal` becomes `auto`.
- **Lookups.** Under `Fulfilment and policies`, a `--fake` run's status reads `Could not reach Etsy. Saved choices are shown.`, an alert starts `Your defaults have not changed. Retry…`, and the button reads `Retry lookups`. The Etsy selects `Production partner`, `Shipping profile` and `Return policy` are disabled. `Preferred print provider` stays enabled: Printify's fake catalog answers with no providers, so the seeded `Monster Digital` shows as not in Printify's list. A real run lists the shop's own choices.
- **Info.** Run `verify.py browser click --role button --name "About Renewal"`. A `note` named `Renewal` opens; Escape closes it on desktop.
- **Currency.** Choose `Connected shops`, then `Change currency…`. Dialog `Changing currency converts nothing` opens. Pick a currency in select `New currency` (options read `<code> · <name>`; in a journey `select_option("USD")` picks by code), tick `I understand prices won't be converted`, then choose `Change to <code>`. With `USD`, `shop.yaml` gets `currency: USD`. `Keep NOK` cancels. To revert, open the dialog again and pick `NOK`.
- **Proof.** Screenshot each section and read back `shop.yaml`.

## Gotchas

- In a real run the connections and lookups come from the real shop (read-only), because launch copies the live `shop.yaml` with its shop ids. In a `--fake` run there is no shop id, so `connection-etsy` and `connection-printify` read `Not connected` and the three Etsy lookup selects are disabled with `Could not reach Etsy. Saved choices are shown.` `shop.yaml` is read once at start.
- `Renewal` needs `--exact`: the `About Renewal` button matches it too.
- A select saves when it loses focus, so focus it before choosing (`verify.py browser select` does), then press Tab. In a journey: `focus()`, `select_option(label=…)`, `blur()`.
- `Change to <code>` stays disabled until the checkbox is ticked.
- `Close Renewal` exists only on phones, where the note is a sheet; on desktop press Escape.
- A save that fails shows `Retry save`; a `shop.yaml` changed on disk shows `Reload shop.yaml`.
- Changing the currency makes every listing invalid (its prices are written in NOK): the editor shows price issues and an order page's design editor loses its models and style reference. Run it last or in its own run, and relaunch before anything else.
