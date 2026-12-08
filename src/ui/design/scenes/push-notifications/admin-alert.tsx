import { LinkSimpleIcon } from "@phosphor-icons/react/dist/csr/LinkSimple";
import { PrinterIcon } from "@phosphor-icons/react/dist/csr/Printer";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { PhoneAdmin } from "./_parts";

export const meta = {
  title: "Alert opens what fixes it",
  viewport: "mobile",
  description:
    "The Etsy sign-in alert opens Connected shops. The other alerts open their own fix: Sync now for a failing sync, Backup for backups.",
};

export default function Frame() {
  return (
    <div className="pn-frame">
      <PhoneAdmin section="connected" warn="connected">
        <section className="b-panel" aria-labelledby="pn-conn">
          <div className="b-panel__head">
            <div>
              <h2 className="b-panel__title" id="pn-conn">
                Connected shops
              </h2>
              <p className="b-panel__lede">
                Listings are created in Printify and published to Etsy. Both shops come from the accounts you signed in
                with, so they can't be changed here.
              </p>
            </div>
          </div>
          <div className="adm-warn" role="alert">
            <WarningIcon size={16} weight="fill" aria-hidden="true" />
            <span>
              Your Etsy sign-in ends on December 20, in 11 days. Orders stop syncing after that. Sign in again on the
              computer with <code>etsy-listings auth</code>.
            </span>
          </div>
          <div className="sa-table">
            <div className="sa-row">
              <StorefrontIcon size={18} />
              <span className="sa-row__label">Etsy shop</span>
              <span className="sa-row__value">
                <strong>NaturallyInkedStudio</strong>
                <span className="sd-sub">Sign-in ends December 20</span>
              </span>
            </div>
            <div className="sa-row">
              <PrinterIcon size={18} />
              <span className="sa-row__label">Printify shop</span>
              <span className="sa-row__value">
                <strong>Naturally Inked Studio</strong>
                <span className="sd-sub">
                  <LinkSimpleIcon size={12} weight="bold" /> Connected to Etsy
                </span>
              </span>
            </div>
          </div>
        </section>
      </PhoneAdmin>
    </div>
  );
}
