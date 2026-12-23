// Direction A on the desktop, where the extension runs in the same Chrome: Send
// still goes through the review, and the extension sends from a background tab so the
// seller never leaves the app.
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { GearIcon } from "@phosphor-icons/react/dist/csr/Gear";
import { ListBulletsIcon } from "@phosphor-icons/react/dist/csr/ListBullets";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import type { ReactNode } from "react";
import { MEAGAN, SHOP } from "./_fixtures";
import { Chat, DraftBubble, Scroll } from "./_parts";
import "./_rs.css";
import "./_desk.css";

const S = "remote-send-v2";

type Page = "orders";

function Shell({ on, children }: { on: Page; children: ReactNode }) {
  const item = (key: string, label: string, icon: ReactNode, count?: number, goto?: string) => (
    <span className={on === key ? "nav-item nav-item--active" : "nav-item"} data-goto={goto}>
      {icon}
      <span style={{ flex: 1 }}>{label}</span>
      {count ? <span className="rs-badge rs-badge--inline">{count}</span> : null}
    </span>
  );
  return (
    <div className="rs rs-desk">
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
          {item("dashboard", "Dashboard", <SquaresFourIcon />)}
          {item("listings", "Listings", <ListBulletsIcon />)}
          {item("orders", "Orders", <ReceiptIcon />, 4, `${S}/desktop`)}
          {item("batches", "Batches", <PackageIcon />)}
          {item("templates", "Listing Templates", <StackIcon />)}
        </nav>
        <div style={{ marginTop: "auto", paddingTop: 12, borderTop: "1px solid var(--color-divider)" }}>
          {item("admin", "Admin", <GearIcon />)}
        </div>
      </aside>
      <main className="rs-desk__main">{children}</main>
    </div>
  );
}

function ExtensionLine({ short = false }: { short?: boolean }) {
  return (
    <p className="rs-pc" style={{ margin: 0 }}>
      <span className="rs-dot" />
      <span>
        {short
          ? "Studio assist sends from a background tab"
          : "Studio assist is on in this Chrome. It sends from a background tab, so you stay here."}
      </span>
    </p>
  );
}

/* — A · On the order: the order page, with the review as a dialog over it — */

export function DesktopA() {
  return (
    <Shell on="orders">
      <div className="rs-desk__page">
        <header className="rs-desk__head">
          <div>
            <p className="rs-soft" style={{ margin: 0 }}>
              Orders / {MEAGAN.receipt}
            </p>
            <h1 style={{ fontSize: 32 }}>Meagan · {MEAGAN.item}</h1>
          </div>
          <span className="rs-tag">Send shipped note</span>
        </header>
        <div className="rs-desk__cols">
          <div className="rs-desk__col">
            <div className="rs-card rs-row">
              <img className="rs-thumb" src={MEAGAN.thumb} alt="" style={{ width: 72, height: 72 }} />
              <div className="rs-grow">
                <strong>{MEAGAN.item}</strong>
                <div className="rs-soft">{MEAGAN.variant} · Qty 1 · $24.99</div>
                <div className="rs-soft">UPS 1Z999AA10123456784 · shipped today</div>
              </div>
            </div>
          </div>
          <div className="rs-desk__col">
            <section className="rs-next">
              <div>
                <span className="rs-eyebrow">Next</span>
                <h2>Send the shipped note</h2>
              </div>
              <div className="rs-row">
                <button type="button" className="btn btn-primary">
                  <PaperPlaneTiltIcon /> Review and send
                </button>
                <button type="button" className="btn btn-secondary">
                  <ArrowSquareOutIcon /> Open in Etsy
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>
      <div className="rs-dim" />
      <div className="rs-desk__dialog" role="dialog" aria-label="Message to Meagan">
        <header className="rs-desk__dialog-head">
          <div className="rs-grow">
            <h2 style={{ fontSize: "var(--text-xl)" }}>Message to Meagan</h2>
            <p className="rs-soft" style={{ margin: 0 }}>
              Etsy conversation · {MEAGAN.chat.length} messages · Order {MEAGAN.receipt}
            </p>
          </div>
          <button type="button" className="rs-round" aria-label="Close" data-goto={`${S}/desktop`}>
            <XIcon />
          </button>
        </header>
        <Scroll end>
          <Chat lines={MEAGAN.chat}>
            <DraftBubble draft={MEAGAN.draft} state="draft" onEdit />
          </Chat>
        </Scroll>
        <footer className="rs-foot rs-desk__dialog-foot">
          <ExtensionLine />
          <div className="rs-row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn btn-secondary">
              <ArrowSquareOutIcon /> Open in Etsy instead
            </button>
            <button type="button" className="btn btn-primary">
              <PaperPlaneTiltIcon /> Send
            </button>
          </div>
        </footer>
      </div>
    </Shell>
  );
}
