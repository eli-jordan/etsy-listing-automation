// The toolbar popup (interactions, *Etsy extension*, Popup): the app connection, the hourly
// check's last run, Check now, Open app, and the App URL with Test connection.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { HourlyResult } from "../background/hourly";
import { ask, type Status } from "../messages";
import "../panel.css";
import { AppMark, minutes } from "../shared";

function LastCheck({ hourly, next, now }: { hourly: HourlyResult | null; next: number | null; now: number }) {
  if (!hourly) return <div className="sa-row">Not run yet</div>;
  return (
    <>
      <div className="sa-row">
        <span>
          Last ran <strong>{minutes(now - hourly.at)} ago</strong>
          {hourly.skipped ? `: skipped. ${hourly.skipped}.` : ", in a background tab"}
        </span>
      </div>
      {hourly.error && <div className="sa-error">{hourly.error}</div>}
      {hourly.opened !== undefined && (
        <ul className="sa-filled">
          <li><b>{hourly.opened}</b> unread conversations opened</li>
          <li><b>{hourly.replies}</b> buyer replies captured and sent to the app</li>
          {hourly.opened > 0 && <li>{hourly.restored ? "Unread marks restored on Etsy" : "Unread marks not restored"}</li>}
        </ul>
      )}
      <div className="sa-meta">
        {next ? `Next check in ${minutes(next - now)}. ` : ""}Skipped when you had Etsy open in the last hour.
      </div>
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
  return (
    <section className="sa-popup" aria-label="Studio assist">
      <header className="sa-head">
        <AppMark />
        <div className="sa-head__title">Studio assist</div>
        <span className="sa-version" title="This build">{status.build}</span>
      </header>
      <div className="sa-sec">
        <div className="sa-sec__title">App connection</div>
        <div className={status.connected ? "sa-row sa-conn" : "sa-row sa-conn sa-conn--off"}>
          <span className="sa-dot" aria-hidden="true" />
          <span>
            {status.connected ? "Connected to " : "Can't reach "}
            <strong>{status.appUrl.replace(/^https?:\/\//, "")}</strong>
          </span>
        </div>
        {status.detail && <div className="sa-meta">{status.detail}</div>}
      </div>
      <div className="sa-sec">
        <div className="sa-sec__title">Hourly check</div>
        <LastCheck hourly={status.hourly} next={status.nextHourly} now={now} />
      </div>
      <div className="sa-actions">
        <button type="button" className="btn-secondary" disabled={checking} onClick={() => void checkNow()}>
          {checking ? "Checking…" : "Check now"}
        </button>
        <button type="button" className="btn-primary" onClick={() => void ask({ type: "openApp" })}>
          Open app
        </button>
      </div>
      <form
        className="sa-settings"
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
        <label htmlFor="sa-app-url">App URL</label>
        <div className="sa-settings__field">
          <input id="sa-app-url" className="input" type="text" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button type="submit" className="btn-secondary">Test connection</button>
        </div>
      </form>
    </section>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(<Popup />);
