import { FlaskIcon } from "@phosphor-icons/react/dist/csr/Flask";
import { useAppConfig } from "../api/appConfig";

/** On a buyer simulator's server (etsy-listings simulator), every page says so: its orders,
 * listings and settings are a test copy, and its Etsy and Printify are fake. */
export function SimulatorBanner() {
  if (!useAppConfig().simulator) return null;
  return (
    <div className="sim-banner" role="note">
      <FlaskIcon size={16} weight="bold" />
      <span>
        <strong>Buyer simulator.</strong> This is a test copy of the workspace: Etsy and Printify
        are fake, design runs are real.
      </span>
      <a className="sim-banner__link" href="/messages">
        Fake Etsy inbox
      </a>
    </div>
  );
}
