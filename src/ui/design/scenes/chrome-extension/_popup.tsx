// The toolbar popup, one take per direction. Same facts in each: the app connection, the hourly
// check (last run, what it did, Check now), Open app, the App URL with Test connection, the build.
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { waiting } from "./_fixtures";
import { AppMark } from "./_page";
import "./_popup.css";

function Head() {
  return (
    <header className="xp-head">
      <AppMark size={24} />
      <span className="xp-title">Studio assist</span>
      <span className="cx-muted xp-build" title="This build">2026.12.03-6</span>
    </header>
  );
}

function Url({ open }: { open: boolean }) {
  return (
    <details className="xp-settings" open={open}>
      <summary>
        App URL <span className="cx-muted">localhost:8000</span>
        <CaretDownIcon size={12} weight="bold" />
      </summary>
      <div className="xp-field">
        <input className="input" type="text" defaultValue="http://localhost:8000" aria-label="App URL" />
        <button type="button" className="btn btn-secondary">Test</button>
      </div>
    </details>
  );
}

export function Popup({ variant, closeGoto }: { variant: "a" | "b" | "c"; closeGoto: string }) {
  if (variant === "a") {
    return (
      <section className="xp cx-ours" aria-label="Studio assist">
        <Head />
        <div className="xp-sec">
          <div className="xp-line">
            <span className="cx-dot cx-dot--waiting" aria-hidden="true" />
            Connected to the app
          </div>
          <div className="xp-line">
            <span className="cx-dot cx-dot--done" aria-hidden="true" />
            <span>
              Hourly check ran <strong>34 min ago</strong>: 2 replies captured
            </span>
          </div>
          <div className="cx-muted">Next in 26 min. Skipped when you've had Etsy open in the last hour.</div>
        </div>
        <div className="xp-actions">
          <button type="button" className="btn btn-secondary"><ArrowClockwiseIcon size={15} />Check now</button>
          <button type="button" className="btn btn-primary" data-goto={closeGoto}>Open app<ArrowSquareOutIcon size={15} /></button>
        </div>
        <Url open={false} />
      </section>
    );
  }
  if (variant === "b") {
    return (
      <section className="xp cx-ours" aria-label="Studio assist">
        <Head />
        <div className="xp-sec">
          <div className="xp-sec__title">Waiting on you · 2</div>
          <ul className="xp-list">
            {waiting.map((w) => (
              <li key={w.buyer}>
                <button type="button" className="xp-item" data-goto={closeGoto}>
                  <span className="xp-item__who">{w.buyer}</span>
                  <span className="tag tag-accent">{w.status}</span>
                  <CaretRightIcon size={13} weight="bold" className="xp-item__go" />
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="xp-sec xp-sec--quiet">
          <div className="xp-line">
            <span className="cx-dot cx-dot--waiting" aria-hidden="true" />
            Connected · hourly check 34 min ago, 2 replies captured
          </div>
          <div className="xp-row">
            <button type="button" className="cx-link"><ArrowClockwiseIcon size={13} weight="bold" />Check now</button>
            <button type="button" className="cx-link" data-goto={closeGoto}><ArrowSquareOutIcon size={13} weight="bold" />Open app</button>
          </div>
        </div>
        <Url open={false} />
      </section>
    );
  }
  return (
    <section className="xp cx-ours" aria-label="Studio assist">
      <Head />
      <div className="xp-status">
        <span className="cx-dot cx-dot--waiting" aria-hidden="true" />
        <div>
          <div className="xp-status__big">Connected</div>
          <div className="cx-muted">App at localhost:8000 · same build as the extension</div>
        </div>
      </div>
      <div className="xp-sec">
        <div className="xp-sec__title">Hourly check</div>
        <ol className="xp-runs">
          <li><span className="xp-runs__t">2:40 PM</span>Opened 2 unread, captured 2 replies, unread marks restored</li>
          <li><span className="xp-runs__t">1:40 PM</span>Skipped: Etsy was open</li>
          <li><span className="xp-runs__t">12:40 PM</span>Nothing new</li>
        </ol>
        <button type="button" className="btn btn-secondary xp-wide"><ArrowClockwiseIcon size={15} />Check now</button>
      </div>
      <Url open />
    </section>
  );
}
