import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { AppMark, BrowserChrome, EtsyPage } from "./_parts";

export const meta = {
  title: "Extension popup · v2",
  viewport: "laptop",
  description: "The toolbar popup: app connection, last hourly check and its result, and a manual check.",
};

export default function Frame() {
  return (
    <BrowserChrome extActive>
      <EtsyPage dim />
      <section className="sa-popup" aria-label="Studio assist">
        <header className="sa-head">
          <AppMark />
          <div className="sa-head__title">Studio assist</div>
          <span className="sa-version">v0.4</span>
        </header>

        <div className="sa-sec">
          <div className="sa-sec__title">App connection</div>
          <div className="sa-row">
            <span className="sa-dot" aria-hidden="true" />
            <span>
              Connected to <strong>localhost:8000</strong>
            </span>
          </div>
        </div>

        <div className="sa-sec">
          <div className="sa-sec__title">Hourly check</div>
          <div className="sa-row">
            <span>
              Last ran <strong>34 min ago</strong>, in a background tab
            </span>
          </div>
          <ul className="sa-filled">
            <li>
              <CheckIcon size={14} weight="bold" />
              <span>
                <b>2</b> unread conversations opened
              </span>
            </li>
            <li>
              <CheckIcon size={14} weight="bold" />
              <span>
                <b>2</b> buyer replies captured and sent to the app
              </span>
            </li>
            <li>
              <CheckIcon size={14} weight="bold" />
              <span>Unread marks restored on Etsy</span>
            </li>
          </ul>
          <div className="sa-meta">Next check in 26 min. Skipped when you had Etsy open in the last hour.</div>
        </div>

        <div className="sa-actions">
          <button type="button" className="btn btn-secondary">
            <ArrowClockwiseIcon size={16} />
            Check now
          </button>
          <button type="button" className="btn btn-primary" data-goto="custom-orders-v8/orders">
            Open app
            <ArrowSquareOutIcon size={16} />
          </button>
        </div>

        <details className="sa-settings" open>
          <summary>
            Settings
            <CaretDownIcon size={12} weight="bold" />
          </summary>
          <div className="sa-settings__body">
            <div className="field">
              <label htmlFor="sa-app-url">App URL</label>
              <div className="sa-settings__field">
                <input id="sa-app-url" className="input" type="text" defaultValue="http://localhost:8000" />
                <button type="button" className="btn btn-secondary">
                  Test connection
                </button>
              </div>
            </div>
          </div>
        </details>
      </section>
    </BrowserChrome>
  );
}
