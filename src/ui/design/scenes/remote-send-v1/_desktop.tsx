// The three directions on the desktop, where the extension runs in the same Chrome: Send
// still goes through the review, and the extension sends from a background tab so the
// seller never leaves the app.
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { ChatCircleTextIcon } from "@phosphor-icons/react/dist/csr/ChatCircleText";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ChecksIcon } from "@phosphor-icons/react/dist/csr/Checks";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { GearIcon } from "@phosphor-icons/react/dist/csr/Gear";
import { ListBulletsIcon } from "@phosphor-icons/react/dist/csr/ListBullets";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { TrayIcon } from "@phosphor-icons/react/dist/csr/Tray";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import type { ReactNode } from "react";
import { INBOX, MEAGAN, PENDING, SARAH, SENT_TODAY, SHIP_BY, SHOP } from "./_fixtures";
import { Chat, DraftBubble, Scroll } from "./_parts";
import "./_rs.css";
import "./_desk.css";

const S = "remote-send-v1";

type Page = "orders" | "outbox" | "messages";

function Shell({ on, extra, children }: { on: Page; extra?: "outbox" | "messages"; children: ReactNode }) {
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
          {item("orders", "Orders", <ReceiptIcon />, extra ? undefined : 4, `${S}/desktop/a-order`)}
          {extra === "outbox" && item("outbox", "Outbox", <TrayIcon />, 3, `${S}/desktop/b-outbox`)}
          {extra === "messages" && item("messages", "Messages", <ChatCircleTextIcon />, 3, `${S}/desktop/c-messages`)}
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
          <button type="button" className="rs-round" aria-label="Close" data-goto={`${S}/desktop/a-order`}>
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

/* — B · Outbox: the queue on the left, the one under review on the right — */

function QueueRow({ name, line, tag, thumb, on, icon }: { name: string; line: string; tag?: ReactNode; thumb: string; on?: boolean; icon?: ReactNode }) {
  return (
    <button type="button" className={on ? "rs-item rs-item--on" : "rs-item"}>
      <img className="rs-thumb" src={thumb} alt="" style={{ width: 38, height: 38 }} />
      <div className="rs-grow">
        <div className="rs-row">
          <span className="rs-item__name rs-grow" style={{ fontSize: "var(--text-md)" }}>
            {name}
          </span>
          {tag}
        </div>
        <div className="rs-soft rs-row" style={{ gap: 4 }}>
          {icon}
          {line}
        </div>
      </div>
    </button>
  );
}

export function DesktopB() {
  return (
    <Shell on="outbox" extra="outbox">
      <div className="rs-desk__split">
        <aside className="rs-desk__queue">
          <div className="rs-row" style={{ padding: "var(--space-4) var(--space-3) var(--space-2)" }}>
            <h1 className="rs-grow" style={{ fontSize: 32 }}>
              Outbox
            </h1>
          </div>
          <Scroll>
            <div className="rs-section">
              <h2 style={{ fontSize: "var(--text-base)" }}>Ready for you · 3</h2>
            </div>
            <div className="rs-list">
              {PENDING.map((p, i) => (
                <QueueRow
                  key={p.key}
                  on={i === 0}
                  name={p.buyer}
                  thumb={p.thumb}
                  line={p === SARAH ? `${SHIP_BY.from} → ${SHIP_BY.picked}` : p.item}
                  tag={<span className={p === SARAH ? "rs-tag rs-tag--warn" : "rs-tag"}>{p === SARAH ? "Ship-by" : p.draft.kind}</span>}
                />
              ))}
            </div>
            <div className="rs-section">
              <h2 style={{ fontSize: "var(--text-base)" }}>Sent today</h2>
            </div>
            <div className="rs-list">
              {SENT_TODAY.map((s) => (
                <QueueRow
                  key={s.buyer}
                  name={`${s.buyer} · ${s.kind}`}
                  thumb={s.thumb}
                  line={`Sent on Etsy · ${s.at}`}
                  icon={<ChecksIcon weight="bold" style={{ color: "var(--color-accent-2-700)" }} />}
                />
              ))}
            </div>
          </Scroll>
        </aside>
        <section className="rs-desk__review">
          <header className="rs-desk__review-head">
            <div className="rs-grow">
              <p className="rs-soft" style={{ margin: 0 }}>
                1 of 3 · Shipped note
              </p>
              <h2 style={{ fontSize: "var(--text-xl)" }}>Meagan · {MEAGAN.item}</h2>
            </div>
            <button type="button" className="btn btn-ghost btn-sm">
              Open order <CaretRightIcon />
            </button>
          </header>
          <Scroll end>
            <Chat lines={MEAGAN.chat} />
          </Scroll>
          <footer className="rs-foot" style={{ gap: "var(--space-3)" }}>
            <div className="rs-card" style={{ background: "var(--color-accent-100)", borderColor: "var(--color-accent-300)" }}>
              <div className="rs-row" style={{ marginBottom: 4 }}>
                <span className="rs-eyebrow rs-grow">Your reply · Shipped note</span>
                <button type="button" className="btn btn-ghost btn-sm">
                  <PencilSimpleIcon /> Edit
                </button>
              </div>
              <div style={{ maxHeight: 132, overflowY: "auto", whiteSpace: "pre-line", fontSize: "var(--text-md)" }}>{MEAGAN.draft.text}</div>
            </div>
            <div className="rs-row">
              <ExtensionLine short />
              <span className="rs-grow" />
              <button type="button" className="btn btn-secondary">
                Skip <kbd className="rs-kbd">S</kbd>
              </button>
              <button type="button" className="btn btn-primary">
                <CheckIcon weight="bold" /> Approve and next <kbd className="rs-kbd rs-kbd--on">A</kbd>
              </button>
            </div>
          </footer>
        </section>
      </div>
    </Shell>
  );
}

/* — C · Messages: conversations, the thread with its composer, and the order beside it — */

export function DesktopC() {
  return (
    <Shell on="messages" extra="messages">
      <div className="rs-desk__three">
        <aside className="rs-desk__queue">
          <div className="rs-row" style={{ padding: "var(--space-4) var(--space-3) var(--space-2)" }}>
            <h1 className="rs-grow" style={{ fontSize: 32 }}>
              Messages
            </h1>
            <button type="button" className="rs-round" aria-label="Search messages">
              <MagnifyingGlassIcon />
            </button>
          </div>
          <Scroll>
            <div className="rs-list">
              {INBOX.map((c, i) => (
                <button key={c.buyer} type="button" className={i === 0 ? "rs-item rs-item--on" : "rs-item"}>
                  <img className="rs-thumb rs-thumb--round" src={c.thumb} alt="" style={{ width: 38, height: 38 }} />
                  <div className="rs-grow">
                    <div className="rs-row">
                      <span className="rs-item__name rs-grow" style={{ fontSize: "var(--text-md)" }}>
                        {c.buyer}
                      </span>
                      <span className="rs-soft">{c.at}</span>
                    </div>
                    <div className="rs-item__line" style={{ WebkitLineClamp: 1, fontSize: "var(--text-sm)" }}>
                      {c.last}
                    </div>
                    {c.chip && (
                      <span className={c.tone === "warn" ? "rs-tag rs-tag--warn" : "rs-tag"} style={{ marginTop: 4 }}>
                        {c.chip}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </Scroll>
        </aside>
        <section className="rs-desk__review">
          <header className="rs-desk__review-head">
            <div className="rs-grow">
              <h2 style={{ fontSize: "var(--text-xl)" }}>Meagan</h2>
              <p className="rs-soft" style={{ margin: 0 }}>
                Order {MEAGAN.receipt} · {MEAGAN.item}
              </p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm">
              <ArrowSquareOutIcon /> Open on Etsy
            </button>
          </header>
          <Scroll end>
            <Chat lines={MEAGAN.chat} />
          </Scroll>
          <footer className="rs-composer">
            <div className="rs-chips">
              {["Shipped note", "Check-in", "Ship-by date", "Write my own"].map((t, i) => (
                <button key={t} type="button" className={i === 0 ? "rs-chip rs-chip--on" : "rs-chip"}>
                  {t}
                </button>
              ))}
            </div>
            <div className="rs-field">
              <div className="rs-field__box" style={{ maxHeight: 150 }}>
                {MEAGAN.draft.text}
              </div>
              <button type="button" className="btn btn-primary rs-send" aria-label="Send">
                <PaperPlaneTiltIcon weight="fill" />
              </button>
            </div>
            <ExtensionLine short />
          </footer>
        </section>
        <aside className="rs-desk__side">
          <img src={MEAGAN.thumb} alt="" style={{ width: "100%", aspectRatio: "1", objectFit: "cover", borderRadius: 12 }} />
          <strong>{MEAGAN.item}</strong>
          <span className="rs-soft">{MEAGAN.variant} · Qty 1</span>
          <span className="rs-tag" style={{ alignSelf: "flex-start" }}>
            Send shipped note
          </span>
          <div className="rs-card" style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: "var(--text-sm)" }}>
            <span className="rs-row" style={{ gap: 6 }}>
              <TruckIcon /> UPS · shipped today
            </span>
            <span className="rs-row" style={{ gap: 6 }}>
              <ClockIcon /> Check-in a day after delivery
            </span>
          </div>
          <button type="button" className="btn btn-secondary" data-goto={`${S}/desktop/a-order`}>
            Open order
          </button>
          <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: "auto", alignSelf: "flex-start" }}>
            <CopyIcon /> Copy message
          </button>
        </aside>
      </div>
    </Shell>
  );
}

