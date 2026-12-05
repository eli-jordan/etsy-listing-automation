// Shared pieces of the Orders-with-follow-ups mockup: the app shell, the merged orders table,
// the follow-up Next card and a plain timeline.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ChatCircleTextIcon } from "@phosphor-icons/react/dist/csr/ChatCircleText";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { GearIcon } from "@phosphor-icons/react/dist/csr/Gear";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import type { ReactNode } from "react";
import type { FollowUpRow } from "../../../src/api/followUps";
import { READING_LABEL } from "../../../src/pages/followUps/followUpText";

const KIND_TITLE = {
  shipped: "Shipped",
  delivered: "Delivered check-in",
  "review-request": "Review request",
} as const;
import { Steps } from "../../../src/pages/followUps/Steps";
import { OrderStatusTag } from "../../../src/pages/orders/OrderStatusTag";
import { ShellSidebar } from "../../../src/shell/ShellSidebar";
import { SHOP, type ListRow, type TimelineItem } from "./_fixtures";
import "../../../src/pages/followUps/followUps.css";
import "../../../src/pages/orders/orders.css";
import "../../../src/phone/index.css";
import "./_ofu.css";

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

/** The app shell: Custom orders is now Orders, and Follow-ups has no entry of its own. */
export function Shell({
  active = "orders",
  phone = false,
  children,
}: {
  active?: "orders" | "admin";
  phone?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="shell">
      <ShellSidebar
        shopName={SHOP}
        footer={
          <span className={active === "admin" ? "nav-item nav-item--active" : "nav-item"}>
            <GearIcon size={18} />
            Admin
          </span>
        }
      >
        <nav className="sidebar__nav">
          <span className="nav-item">
            <Svg>
              <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
              <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
              <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
              <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
            </Svg>
            Dashboard
          </span>
          <span className="nav-item">
            <Svg>
              <circle cx="4.5" cy="6" r="1.1" fill="currentColor" stroke="none" />
              <line x1="8.5" y1="6" x2="20" y2="6" />
              <circle cx="4.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
              <line x1="8.5" y1="12" x2="20" y2="12" />
              <circle cx="4.5" cy="18" r="1.1" fill="currentColor" stroke="none" />
              <line x1="8.5" y1="18" x2="20" y2="18" />
            </Svg>
            Listings
          </span>
          <span
            className={active === "orders" ? "nav-item nav-item--active" : "nav-item"}
            data-goto="orders-follow-ups/list"
          >
            <ReceiptIcon />
            Orders
            {!phone && <span className="co-nav-count">6</span>}
          </span>
          <span className="nav-item">
            <PackageIcon />
            Batches
          </span>
          <span className="nav-item">
            <StackIcon />
            {phone ? "Templates" : "Listing Templates"}
          </span>
          <span className="nav-item">
            <Svg>
              <rect x="7.5" y="7.5" width="13.5" height="13.5" rx="2" />
              <path d="M3.5 15.5v-10a2 2 0 0 1 2-2h10" />
            </Svg>
            {phone ? "Mockups" : "Mockup Templates"}
          </span>
        </nav>
      </ShellSidebar>
      <main className="shell__main">{children}</main>
    </div>
  );
}

/** The order page each row opens in this mockup. */
export function rowFrame(row: ListRow): string | undefined {
  if (row.receipt === 4238047463) return "orders-follow-ups/regular-order/a-current";
  if (row.receipt === 4271000004) return "orders-follow-ups/stock-order-reply";
  if (row.receipt === 4270998812) return "orders-follow-ups/custom-shipped";
  return undefined;
}

export function SendButton({ row, small = true }: { row: ListRow; small?: boolean }) {
  if (!row.send) return null;
  return (
    <button
      type="button"
      className={small ? "btn btn-primary btn-sm ofu-send" : "btn btn-primary ofu-send"}
      title={`Opens the order on Etsy with the ${KIND_TITLE[row.send].toLowerCase()} message filled in`}
      onClick={(event) => event.stopPropagation()}
    >
      <PaperPlaneTiltIcon aria-hidden="true" />
      Send
    </button>
  );
}

export function Thumb({ row }: { row: ListRow }) {
  return <img className={row.custom ? "co-thumb" : "co-thumb ofu-thumb--shirt"} src={row.thumb} alt="" />;
}

/** One table for every order: custom orders with their proof steps, regular orders with their
 * follow-up messages. A message due now sends straight from its row. */
export function OrdersTable({ rows }: { rows: ListRow[] }) {
  return (
    <table className="listings co-table ofu-table">
      <colgroup>
        <col style={{ width: "24%" }} />
        <col style={{ width: "22%" }} />
        <col style={{ width: "16%" }} />
        <col />
        <col style={{ width: "72px" }} />
      </colgroup>
      <thead>
        <tr>
          <th>Order</th>
          <th>Item</th>
          <th>Status</th>
          <th>Next</th>
          <th>Ship by</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.receipt} className="co-row" data-goto={rowFrame(row)}>
            <td>
              <span className="co-order-cell">
                <Thumb row={row} />
                <span>
                  <span className="co-order-cell__id co-num">#{row.receipt}</span>
                  <br />
                  <span className="co-muted co-small">
                    {row.buyer} · {row.placed}
                  </span>
                </span>
              </span>
            </td>
            <td>
              {row.item}
              <br />
              <span className="co-muted co-small">
                {row.variant}
                {row.custom && <span className="tag tag-neutral ofu-custom">Custom</span>}
              </span>
            </td>
            <td>
              <OrderStatusTag tone={row.tone} label={row.label} />
            </td>
            <td className="co-small">
              <span className="ofu-next">
                <span className="ofu-next__text">
                  {row.next}
                  {row.stars && (
                    <span className="fu-stars" aria-label={`${row.stars} stars`}>
                      {" "}
                      {"★".repeat(row.stars)}
                    </span>
                  )}
                </span>
                <SendButton row={row} />
              </span>
            </td>
            <td className="co-num co-nowrap">{row.shipBy ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function GroupHead({ title, count, hint }: { title: string; count: number; hint?: string }) {
  return (
    <div className="co-group__head">
      <h2 className="co-group__title">{title}</h2>
      <span className="co-muted co-num">{count}</span>
      {hint && <span className="co-muted co-small fu-group__hint">{hint}</span>}
    </div>
  );
}

/** The order page's header row: back to Orders, the receipt, its status and the facts. */
export function OrderTop({
  receipt,
  tone,
  label,
  facts,
  steps,
}: {
  receipt: number;
  tone: ListRow["tone"];
  label: string;
  facts: string[];
  steps: ReactNode;
}) {
  return (
    <div className="ox-top">
      <div className="ox-headrow">
        <span className="back-crumb" data-goto="orders-follow-ups/list">
          <ArrowLeftIcon aria-hidden="true" />
          Orders
        </span>
        <div className="page-head ox-head">
          <h1 className="page-head__title co-num">#{receipt}</h1>
          <OrderStatusTag tone={tone} label={label} />
          <span className="page-head__meta">{facts.join(" · ")}</span>
        </div>
      </div>
      {steps}
    </div>
  );
}

/** The Next card for a follow-up: the message due, filled for this order, and how to send it. */
export function FollowUpNext({ row, phone = false }: { row: FollowUpRow; phone?: boolean }) {
  const name = row.buyer_first_name ?? "the buyer";
  if (row.due && row.message) {
    return (
      <section className="ox-next ofu-next-card" aria-label="Next step">
        <div>
          <span className="ox-next__eyebrow">Next</span>
          <h2 className="ox-next__title">
            Send {name} the {KIND_TITLE[row.due].toLowerCase()} {row.due === "review-request" ? "" : "note"}
          </h2>
        </div>
        <p className="fu-message">{row.message}</p>
        <div className="ox-next__actions">
          {phone ? (
            <>
              <a className="btn btn-primary" href="#copy-and-open">
                <ArrowSquareOutIcon aria-hidden="true" />
                Copy &amp; open in Etsy
              </a>
              <button type="button" className="btn btn-secondary">
                <CheckIcon aria-hidden="true" />
                Mark as sent
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-primary">
                <PaperPlaneTiltIcon aria-hidden="true" />
                Send on Etsy
              </button>
              <button type="button" className="btn btn-secondary">
                <CopyIcon aria-hidden="true" />
                Copy
              </button>
            </>
          )}
        </div>
        <p className="ofu-hint">
          {phone
            ? `Copies the message and opens your conversation with ${name} in the Sell on Etsy app. Paste it, send, then mark it sent here.`
            : "Studio assist fills it into the Etsy conversation, and this moves on once you press Send there."}
        </p>
        <div className="ofu-quiet">
          {!phone && (
            <button type="button" className="btn btn-ghost btn-sm" title="You sent it another way">
              <CheckIcon aria-hidden="true" />
              Mark as sent
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm">
            Skip this message
          </button>
        </div>
      </section>
    );
  }
  const reply = row.reply;
  return (
    <section className="ox-next ofu-next-card ofu-next-card--needs" aria-label="Next step">
      <div>
        <span className="ox-next__eyebrow">Next</span>
        <h2 className="ox-next__title">Answer {name}</h2>
      </div>
      {reply && (
        <figure className="fu-quote">
          <blockquote>“{reply.text}”</blockquote>
          <figcaption className="co-small">
            <span className="co-muted">Reads as </span>
            <strong>{reply.reading ? READING_LABEL[reply.reading] : "unclear"}</strong>
            {reply.note && <span className="co-muted"> · {reply.note}</span>}
          </figcaption>
        </figure>
      )}
      <p className="ox-next__body">
        No review request goes to a buyer who isn't happy. Sort it out with {name}, then mark it handled.
      </p>
      <div className="ox-next__actions">
        <button type="button" className="btn btn-primary">
          <ChatCircleTextIcon aria-hidden="true" />
          Reply on Etsy
        </button>
        <button type="button" className="btn btn-secondary">
          <CheckIcon aria-hidden="true" />
          Handled
        </button>
      </div>
      <div className="ofu-quiet">
        <span className="co-muted co-small">Read it wrong?</span>
        <button type="button" className="btn btn-ghost btn-sm">
          <SmileyIcon aria-hidden="true" />
          They're happy after all
        </button>
      </div>
    </section>
  );
}

/** The three messages, under the Next card. */
export function MessageSteps({ row }: { row: FollowUpRow }) {
  return (
    <section className="ofu-steps-panel" aria-label="Follow-up messages">
      <h2 className="ofu-panel-title">Follow-up messages</h2>
      <Steps steps={row.steps} />
    </section>
  );
}

export function Timeline({ items }: { items: TimelineItem[] }) {
  return (
    <>
      <div className="ox-tl-bar">
        <h2>Timeline</h2>
        <span className="ox-link">
          <ArrowSquareOutIcon aria-hidden="true" /> Etsy
        </span>
      </div>
      <ol className="ox-tl ofu-tl">
        {items.map((item) => (
          <li key={`${item.at}-${item.title}`} className="ox-tl__item">
            <span className="ox-tl__icon" aria-hidden="true" />
            <div className="ox-tl__body">
              <div className="ox-tl__head">
                <span className="ox-tl__who">{item.who}</span>
                <span className="co-muted co-small">{item.at}</span>
              </div>
              <p className="ox-tl__title">{item.title}</p>
              {item.detail && <p className="ox-tl__detail">{item.detail}</p>}
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

/** A regular order's left column: what was bought, and where the parcel is. */
export function ItemPanel({
  shirt,
  title,
  variant,
  price,
  parcel,
  delivered,
}: {
  shirt: string;
  title: string;
  variant: string;
  price: string;
  parcel?: { carrier: string; number: string; shipped: string };
  delivered?: string;
}) {
  return (
    <section className="ofu-item" aria-label="What they bought">
      <img className="ofu-item__photo" src={shirt} alt="" />
      <dl className="ox-facts">
        <dt>Item</dt>
        <dd>
          <span className="ox-link">{title}</span>
        </dd>
        <dt>Shirt</dt>
        <dd>{variant}</dd>
        <dt>Paid</dt>
        <dd>{price}</dd>
        {parcel && (
          <>
            <dt>Shipped</dt>
            <dd>
              {parcel.shipped} · {parcel.carrier}{" "}
              <span className="ox-link">
                <TruckIcon aria-hidden="true" /> Track {parcel.number.slice(-6)}
              </span>
            </dd>
          </>
        )}
        <dt>Delivered</dt>
        <dd>{delivered ?? <span className="co-muted">Not yet</span>}</dd>
      </dl>
    </section>
  );
}
