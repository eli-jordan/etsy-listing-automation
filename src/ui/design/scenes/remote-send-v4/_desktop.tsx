// The desktop order page: the item on the left, the Next card and the timeline on the right,
// with the shipped note waiting at the timeline's end. Send has the extension send it from a
// background tab, so the seller stays in the app.
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { GearIcon } from "@phosphor-icons/react/dist/csr/Gear";
import { ListBulletsIcon } from "@phosphor-icons/react/dist/csr/ListBullets";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { MEAGAN, SHOP } from "./_fixtures";
import { Mockup, Timeline } from "./_timeline";
import "./_rs.css";
import "./_glass.css";
import "./_desk.css";

function Shell({ children }: { children: ReactNode }) {
  const item = (label: string, icon: ReactNode, on = false, count?: number) => (
    <span className={on ? "nav-item nav-item--active" : "nav-item"}>
      {icon}
      <span style={{ flex: 1 }}>{label}</span>
      {count ? <span className="rs-badge rs-badge--inline">{count}</span> : null}
    </span>
  );
  return (
    <div className="rs gl rs-desk">
      <aside className="sidebar">
        <div className="sidebar__brand">
          <span className="rs-desk__logo" aria-hidden="true" />
          <div>
            <div style={{ fontFamily: "var(--font-heading)", fontSize: "var(--text-lg)", lineHeight: 1.1 }}>Listings</div>
            <div className="rs-row" style={{ gap: 5, marginTop: 2, fontSize: "var(--text-xs)", color: "var(--ink-soft)" }}>
              <span className="rs-dot" style={{ width: 6, height: 6, boxShadow: "none" }} />
              {SHOP}
            </div>
          </div>
        </div>
        <nav className="sidebar__nav">
          {item("Dashboard", <SquaresFourIcon />)}
          {item("Listings", <ListBulletsIcon />)}
          {item("Orders", <ReceiptIcon />, true, 4)}
          {item("Batches", <PackageIcon />)}
          {item("Listing Templates", <StackIcon />)}
        </nav>
        <div style={{ marginTop: "auto", paddingTop: 12, borderTop: "1px solid var(--color-divider)" }}>
          {item("Admin", <GearIcon />)}
        </div>
      </aside>
      <main className="rs-desk__main">{children}</main>
    </div>
  );
}

export function DesktopOrder() {
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, []);
  return (
    <Shell>
      <div className="rs-desk__page rs-desk__order">
        <header className="rs-desk__head">
          <div>
            <p className="rs-soft" style={{ margin: 0 }}>
              Orders / {MEAGAN.receipt}
            </p>
            <h1 style={{ fontSize: 32 }}>
              {MEAGAN.buyer} · {MEAGAN.item}
            </h1>
          </div>
          <div className="rs-row">
            <span className="rs-tag">Send shipped note</span>
            <button type="button" className="sl-btn sl-btn--sm sl-btn--glass">
              <ArrowSquareOutIcon /> Open in
            </button>
          </div>
        </header>
        <div className="rs-desk__cols">
          <div className="rs-desk__col">
            <div className="gl-panel">
              <Mockup picture={MEAGAN.hero} className="rs-desk__item" />
              <div>
                <strong>{MEAGAN.item}</strong>
                <div className="rs-soft">{MEAGAN.variant} · Qty 1 · $24.99</div>
              </div>
            </div>
            <div className="gl-panel">
              <span className="gl-kicker">Parcel</span>
              <span>UPS 1Z999AA10123456784 · shipped today, 1:04 pm</span>
            </div>
          </div>
          <div className="rs-desk__col" style={{ minHeight: 0 }}>
            <section className="gl-panel">
              <div>
                <span className="gl-kicker">Next</span>
                <h2>Send the shipped note</h2>
                <p className="rs-muted" style={{ marginTop: 4 }}>
                  It&apos;s at the end of the timeline. Send it there; Studio assist sends it from a
                  background tab.
                </p>
              </div>
              <div className="sl-links">
                <button type="button" className="sl-link">
                  <ArrowSquareOutIcon /> Open in Etsy instead
                </button>
                <button type="button" className="sl-link sl-link--quiet">
                  <CopyIcon /> Copy
                </button>
                <button type="button" className="sl-link sl-link--quiet">
                  Mark as sent
                </button>
              </div>
            </section>
            <div className="gl-panel rs-desk__tl" ref={scroller}>
              <Timeline order={MEAGAN} state="draft" sendTo="remote-send-v4/desktop" />
            </div>
          </div>
        </div>
      </div>
    </Shell>
  );
}
