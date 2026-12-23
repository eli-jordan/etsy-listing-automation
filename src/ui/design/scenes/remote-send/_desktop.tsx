// The desktop order page as the app draws it today (OrderPage.tsx): the head, the buyer and
// ship-date strip, the stage chain, the item or design on the left, the Next card and the
// timeline on the right. Two things change: the Next card's button is the liquid-glass
// "Review ↓" that scrolls the timeline to the draft, and the draft at the timeline's end has
// Send, which the Chrome extension carries out from a background tab.
import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { GearIcon } from "@phosphor-icons/react/dist/csr/Gear";
import { ListBulletsIcon } from "@phosphor-icons/react/dist/csr/ListBullets";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { SkipForwardIcon } from "@phosphor-icons/react/dist/csr/SkipForward";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import etsy from "../../../src/pages/orders/brands/etsy.png";
import printify from "../../../src/pages/orders/brands/printify.png";
import petFrenchie from "../../assets/custom-orders/pet-french-bulldog.jpg";
import designA from "../../assets/custom-orders/design-western-gpt-french-bulldog.webp";
import designB from "../../assets/custom-orders/design-western-nb-french-bulldog-v2.webp";
import { HANNAH, MEAGAN, SHOP, type Order } from "./_fixtures";
import { Mockup, Timeline } from "./_timeline";
import "./_rs.css";
import "./_desk.css";

const S = "remote-send";

function Shell({ children }: { children: ReactNode }) {
  const item = (label: string, icon: ReactNode, on = false, count?: number) => (
    <span className={on ? "nav-item nav-item--active" : "nav-item"}>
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

/** OrderHead: back to Orders, the receipt, its status, what was ordered, Open in. */
function Head({ order, status }: { order: Order; status: string }) {
  return (
    <div className="dk-head">
      <span className="page-head__crumb">← Orders</span>
      <div className="dk-head__row">
        <h1 className="dk-head__title">#{order.receipt}</h1>
        <span className="dk-pill">{status}</span>
        <span className="dk-head__meta">
          {order.item} · {order.variant}
        </span>
        <span style={{ marginLeft: "auto" }}>
          <button type="button" className="btn btn-secondary">
            <ArrowSquareOutIcon /> Open in <CaretDownIcon />
          </button>
        </span>
      </div>
    </div>
  );
}

/** OrderSides: Etsy's side, then Printify's. */
function Sides({ order, will }: { order: Order; will: [string, string] }) {
  return (
    <section className="dk-sides" aria-label="Buyer and ship dates">
      <div className="dk-side">
        <img src={etsy} alt="" />
        <div>
          <span>
            <b>{order.buyer} R.</b> <span className="dk-soft">Etsy buyer</span>
          </span>
          <span>
            <span className="dk-soft">Ship by</span> <b>in 3 days</b> <small className="dk-soft">Thu, Dec 24</small>
          </span>
        </div>
      </div>
      <div className="dk-side">
        <img src={printify} alt="" />
        <div>
          <span>
            <b>{order.buyer} R.</b> <span className="dk-soft">recipient</span>
          </span>
          <span>
            <span className="dk-soft">{will[0]}</span> <b>{will[1]}</b>
          </span>
        </div>
      </div>
    </section>
  );
}

/** StageChain at page size: a node per stage, its name under it. */
function Stages({ names, at }: { names: string[]; at: number }) {
  return (
    <ol className="dk-chain">
      {names.map((name, i) => (
        <li key={name} className={i < at ? "done" : i === at ? "now" : ""}>
          <span className="dk-chain__node">{i < at ? <CheckIcon weight="bold" /> : i + 1}</span>
          <span className="dk-chain__name">{name}</span>
        </li>
      ))}
    </ol>
  );
}

/** The Next card (ui.ts NEXT): the step, then one orange button that scrolls the timeline to
 * the draft, then the step's other ways out, quiet, under a hairline. */
function Next({
  title,
  body,
  review,
  quiet,
}: {
  title: string;
  body: string;
  review: string;
  quiet: ReactNode;
}) {
  return (
    <section className="dk-next" aria-label="Next step">
      <div className="dk-next__main">
        <span className="eyebrow" style={{ color: "var(--color-accent-700)" }}>
          Next
        </span>
        <h2 className="dk-next__title">{title}</h2>
        <p className="dk-next__body">{body}</p>
        <a className="btn btn-primary dk-next__go" href="#outgoing">
          {review} <ArrowDownIcon weight="bold" />
        </a>
      </div>
      <div className="dk-next__quiet">{quiet}</div>
    </section>
  );
}

function Quiet({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <button type="button" className="dk-quiet">
      {icon}
      {children}
    </button>
  );
}

/** The right column's timeline, opened at the newest, where the draft waits. */
function TimelineColumn({ order, sendTo }: { order: Order; sendTo: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, []);
  return (
    <div className="dk-tl" ref={scroller}>
      <Timeline order={order} state="draft" sendTo={sendTo} />
    </div>
  );
}

export function DesktopRegular() {
  return (
    <Shell>
      <div className="dk-page">
        <div className="dk-top">
          <Head order={MEAGAN} status="Send shipped note" />
          <Sides order={MEAGAN} will={["Shipped", "today, 1:04 pm"]} />
          <Stages names={["Ordered", "Shipped", "Delivered", "Check-in", "Review"]} at={2} />
        </div>
        <div className="dk-grid">
          <div className="dk-left">
            <figure className="dk-figure dk-figure--item">
              <Mockup picture={MEAGAN.hero} className="dk-item" />
              <figcaption className="dk-caption">
                <strong className="dk-link">{MEAGAN.item}</strong>
                <span>{MEAGAN.variant}</span>
              </figcaption>
            </figure>
            <dl className="dk-facts dk-ruled">
              <dt>Placed</dt>
              <dd>Nov 18</dd>
              <dt>Shipped</dt>
              <dd>
                Dec 21 · UPS <span className="dk-link">1Z999AA10123456784</span>
              </dd>
              <dt>Delivered</dt>
              <dd className="dk-soft">Not yet</dd>
            </dl>
          </div>
          <aside className="dk-right" aria-label="Next step and timeline">
            <Next
              title="Send the shipped note"
              body="UPS picked it up 2 hours ago. The note to Meagan is ready at the end of the timeline."
              review="Review the note"
              quiet={
                <>
                  <Quiet icon={<CheckIcon />}>Mark as sent</Quiet>
                  <Quiet icon={<SkipForwardIcon />}>Skip this message</Quiet>
                </>
              }
            />
            <TimelineColumn order={MEAGAN} sendTo={`${S}/desktop`} />
          </aside>
        </div>
      </div>
    </Shell>
  );
}

export function DesktopCustom() {
  return (
    <Shell>
      <div className="dk-page">
        <div className="dk-top">
          <Head order={HANNAH} status="Send proof 1" />
          <Sides order={HANNAH} will={["Will ship", "after approval"]} />
          <Stages names={["Photo", "Proof", "Buyer approval", "Printing", "Shipped"]} at={1} />
        </div>
        <div className="dk-grid">
          <div className="dk-left">
            <div className="dk-stage">
              <figure className="dk-figure">
                <div className="dk-art dk-art--design">
                  <img src={designA} alt="Candidate 1" />
                  <span className="dk-edit">
                    <PencilSimpleIcon /> Edit
                  </span>
                </div>
                <figcaption className="dk-caption">Candidate 1 · GPT Image 2</figcaption>
              </figure>
              <figure className="dk-figure">
                <div className="dk-art">
                  <Mockup picture={HANNAH.hero} className="dk-item" />
                  <span className="dk-edit">
                    <PencilSimpleIcon /> Edit
                  </span>
                </div>
                <figcaption className="dk-caption">Ivory · L · listing&apos;s mockup</figcaption>
              </figure>
            </div>
            <div className="dk-cands">
              <span className="dk-cand on">
                <img src={designA} alt="" />
                <span>
                  <b>Candidate 1</b>
                  <small>GPT Image 2</small>
                </span>
              </span>
              <span className="dk-cand">
                <img src={designB} alt="" />
                <span>
                  <b>Candidate 2</b>
                  <small>Nano Banana 2.1</small>
                </span>
              </span>
            </div>
            <div className="dk-buyer dk-ruled">
              <img src={petFrenchie} alt="Biscuit" />
              <dl className="dk-facts">
                <dt>Buyer</dt>
                <dd>Hannah R. · placed Fri</dd>
                <dt>Name on shirt</dt>
                <dd>None given</dd>
                <dt>Shirt</dt>
                <dd>{HANNAH.variant}</dd>
                <dt>Listing</dt>
                <dd className="dk-link">{HANNAH.item}</dd>
              </dl>
            </div>
          </div>
          <aside className="dk-right" aria-label="Next step and timeline">
            <Next
              title="Send proof 1"
              body="Candidate 1 is on Hannah's Ivory shirt. The proof message, mockup attached, is ready at the end of the timeline."
              review="Review the proof"
              quiet={
                <>
                  <Quiet icon={<PencilSimpleIcon />}>Refine design</Quiet>
                  <Quiet icon={<TShirtIcon />}>Adjust mockup</Quiet>
                </>
              }
            />
            <TimelineColumn order={HANNAH} sendTo={`${S}/desktop-custom`} />
          </aside>
        </div>
      </div>
    </Shell>
  );
}
