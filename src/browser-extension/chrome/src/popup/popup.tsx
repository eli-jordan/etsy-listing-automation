// The toolbar popup (interactions, *Etsy extension*, Popup; marver board chrome-extension,
// direction B): the orders waiting on the seller first, then the app connection and the
// hourly check (Check now, Open app), and the App URL with Test connection, folded away.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { HourlyResult } from "../background/hourly";
import { addFaces } from "../faces";
import { ask, type Status } from "../messages";
import "../panel.css";
import { AppMark, Icon, minutes } from "../shared";

/** The order on Etsy, where the seller can open the buyer's conversation; a follow-up due is
 * handed off, so the conversation's panel offers it. */
const etsyOrder = (receipt: number, message?: string | null) =>
  `https://www.etsy.com/your/orders/sold?order_id=${receipt}${message ? `#studio-assist=${message}` : ""}`;

function Hourly({ hourly, next, now }: { hourly: HourlyResult | null; next: number | null; now: number }) {
  if (!hourly) return <span>Hourly check: not run yet</span>;
  const did = hourly.skipped
    ? `skipped. ${hourly.skipped}.`
    : hourly.opened !== undefined
      ? `${hourly.replies ?? 0} buyer replies captured${hourly.opened > 0 && !hourly.restored ? ", unread marks not restored" : ""}`
      : "ran";
  return (
    <>
      <span>
        Hourly check {minutes(now - hourly.at)} ago: {did}
        {next ? ` Next in ${minutes(next - now)}.` : ""}
      </span>
      {hourly.error && <div className="sa-error">{hourly.error}</div>}
    </>
  );
}

function Popup() {
  const [status, setStatus] = useState<Status | null>(null);
  const [now, setNow] = useState(0);
  const [url, setUrl] = useState("");
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    void ask({ type: "status" }).then((s) => {
      setNow(Date.now());
      setStatus(s);
      setUrl(s.appUrl);
    });
  }, []);

  async function checkNow() {
    setChecking(true);
    await ask({ type: "checkNow" });
    setStatus(await ask({ type: "status" }));
    setNow(Date.now());
    setChecking(false);
  }

  if (!status) return null;
  const host = status.appUrl.replace(/^https?:\/\//, "");
  const waiting = status.needsYou;
  return (
    <section className="sa-popup" aria-label="Listings">
      <header className="sa-head">
        <AppMark />
        <div className="sa-head__title">Listings</div>
        <span className="sa-version" title="This build">{status.build}</span>
      </header>
      {waiting && (
        <div className="sa-sec">
          <div className="sa-sec__title">Waiting on you · {waiting.length}</div>
          {waiting.length === 0 ? (
            <span className="sa-muted">Nothing is waiting on you.</span>
          ) : (
            <ul className="sa-list">
              {waiting.map((o) => (
                <li key={o.receipt}>
                  <button type="button" className="sa-item" title="Open the order on Etsy" onClick={() => void chrome.tabs.create({ url: etsyOrder(o.receipt, o.message) })}>
                    <span className="sa-item__who">{o.buyer_first_name ?? `#${o.receipt}`}</span>
                    <span className="tag">{o.label}</span>
                    <Icon name="caretRight" size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="sa-sec sa-sec--quiet">
        <div className="sa-row">
          <span className={status.connected ? "sa-dot" : "sa-dot sa-dot--off"} aria-hidden="true" />
          <span>
            {status.connected ? "Connected to " : "Can't reach "}
            <strong>{host}</strong>
            {status.detail ? `. ${status.detail}` : ""}
          </span>
        </div>
        <Hourly hourly={status.hourly} next={status.nextHourly} now={now} />
        <div className="sa-row sa-row--links">
          <button type="button" className="sa-link" disabled={checking} onClick={() => void checkNow()}>
            <Icon name="refresh" size={13} />
            {checking ? "Checking…" : "Check now"}
          </button>
          <button type="button" className="sa-link" onClick={() => void ask({ type: "openApp" })}>
            <Icon name="external" size={13} />
            Open app
          </button>
        </div>
      </div>
      <details className="sa-settings" open={!status.connected}>
        <summary>
          App URL <span className="sa-muted">{host}</span>
          <Icon name="caretDown" size={12} />
        </summary>
        <form
          className="sa-settings__field"
          onSubmit={(event) => {
            event.preventDefault();
            // From the popup itself, so Chrome can ask for Local Network Access (spike 6).
            void fetch(`${url.replace(/\/+$/, "")}/api/extension/version`).catch(() => {});
            void ask({ type: "setAppUrl", url }).then((s) => {
              setStatus(s);
              setUrl(s.appUrl);
            });
          }}
        >
          <input id="sa-app-url" className="input" type="text" aria-label="App URL" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button type="submit" className="btn-secondary">Test connection</button>
        </form>
      </details>
    </section>
  );
}

addFaces(document.fonts);
createRoot(document.getElementById("root") as HTMLElement).render(<Popup />);
