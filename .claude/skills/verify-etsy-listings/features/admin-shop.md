# Admin: shop

The Shop half of Admin edits `shop.yaml`: which Etsy and Printify shops are connected (read-only, with the commands that connect them), the shop currency, and the defaults every new listing takes (how items are made, who made them, production partner, shipping profile, renewal and more).

## Sub-features

- `admin-connections` shows the Etsy and Printify connections, or `Not connected` with the setup command.
- `admin-currency` changes the shop currency through a confirm dialog.
- `admin-defaults` edits the listing defaults, saving each field when it loses focus.
- `admin-info` opens an `About <field>` note for a setting.

## How to get to it (user POV)

- Choose `Admin` in the sidebar footer, then the `Connected shops` or `Listing defaults` link under `Shop shop.yaml` (`/admin`, `/admin?section=defaults`).

## Driving it with verify.py

Preconditions:

- A fresh launch: `shop.yaml` has `shop_name: TakeAHikeTees`, currency NOK and no shop ids.

- **Connections.** Run `verify.py browser goto /admin` and `verify.py browser wait --role heading --name "Connected shops"`. The rows `connection-etsy` and `connection-printify` (test ids) show the real shops in a real run, or `Not connected` with their setup commands in a `--fake` run.
- **Defaults.** Run `verify.py browser click --role link --name "Listing defaults"`. In radiogroup `How your items are made`, choose `Custom`, or change combobox `Renewal` and blur. Status `Saved` appears, and `etsy.listing_defaults` changes in `shop.yaml`.
- **Currency.** Choose `Change currency…`, pick a currency in the dialog and confirm. `etsy.currency` changes in `shop.yaml`.
- **Info.** Choose `About Renewal`. A `note` named `Renewal` opens; `Close Renewal` closes it.
- **Proof.** Screenshot each section and read back `shop.yaml`.

## Gotchas

- In a real run the connections and lookups come from the real shop (read-only), because launch copies the live `shop.yaml` with its shop ids. In a `--fake` run there is no shop id, so `connection-etsy` and `connection-printify` read `Not connected` and the comboboxes offer only their defaults. `shop.yaml` is read once at start.
- A save that fails shows `Retry save`; a `shop.yaml` changed on disk shows `Reload shop.yaml`.
- Changing the currency changes every price the editor shows; relaunch before price recipes.
