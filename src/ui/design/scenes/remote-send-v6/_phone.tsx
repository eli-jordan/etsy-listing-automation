// The phone order page in its glass style, with the message to send at the end of its timeline.
// `view="timeline"` opens the page scrolled down to that message, as Review takes you there.
import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { HANNAH, MEAGAN, SARAH, SHIP_BY, type Order } from "./_fixtures";
import { Mockup, Timeline, type SendState } from "./_timeline";
import "./_rs.css";
import "./_glass.css";

const S = "remote-send-v6";

function NextRegular() {
  return (
    <section className="gl-panel" aria-label="Next step">
      <div>
        <span className="gl-kicker">Next</span>
        <h2>Send the shipped note</h2>
        <p className="rs-muted" style={{ marginTop: 4 }}>
          UPS picked it up 2 hours ago. The note is ready at the end of the timeline.
        </p>
      </div>
      <button type="button" className="sl-btn sl-btn--full" data-goto={`${S}/draft`}>
        Review the note <ArrowDownIcon weight="bold" />
      </button>
      <div className="sl-links">
        <button type="button" className="sl-link">
          <CopyIcon /> Copy & open in Etsy
        </button>
        <button type="button" className="sl-link sl-link--quiet">
          Mark as sent
        </button>
      </div>
    </section>
  );
}

/** The ship-by card the app already has: pick the new date here, then review the note. */
function NextShipBy() {
  return (
    <section className="gl-panel" aria-label="Ship-by date at risk">
      <div className="rs-row" style={{ alignItems: "flex-start" }}>
        <WarningIcon weight="fill" style={{ color: "var(--color-warning)", fontSize: 20, flex: "none", marginTop: 2 }} />
        <div>
          <h2>Ship-by date at risk</h2>
          <p className="rs-muted" style={{ marginTop: 4 }}>
            Printify expects to ship it {SHIP_BY.estimate}, two days after Etsy&apos;s {SHIP_BY.from}.
          </p>
        </div>
      </div>
      <label className="sb-pick">
        New date
        <select defaultValue={SHIP_BY.choices[1]}>
          {SHIP_BY.choices.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <button type="button" className="sl-btn sl-btn--full" data-goto={`${S}/ship-by-draft`}>
        Review the note <ArrowDownIcon weight="bold" />
      </button>
      <div className="sl-links">
        <button type="button" className="sl-link sl-link--quiet">
          I changed it on Etsy
        </button>
        <button type="button" className="sl-link sl-link--quiet">
          Dismiss
        </button>
      </div>
    </section>
  );
}

function NextCustom() {
  return (
    <section className="gl-panel" aria-label="Next step">
      <div>
        <span className="gl-kicker">Next</span>
        <h2>Send proof 1</h2>
        <p className="rs-muted" style={{ marginTop: 4 }}>
          Candidate 1 is on Hannah&apos;s Ivory shirt. The proof message is ready at the end of the
          timeline.
        </p>
      </div>
      <button type="button" className="sl-btn sl-btn--full" data-goto={`${S}/custom-draft`}>
        Review the proof <ArrowDownIcon weight="bold" />
      </button>
      <div className="sl-links">
        <button type="button" className="sl-link">
          Design editor
        </button>
        <button type="button" className="sl-link">
          Mockup
        </button>
      </div>
    </section>
  );
}

function Head({ order, tag, tone }: { order: Order; tag: string; tone?: "warn" | "ok" }) {
  return (
    <div>
      <div className="rs-row" style={{ marginBottom: 6 }}>
        <span className={tone ? `rs-tag rs-tag--${tone}` : "rs-tag"}>{tag}</span>
        <span className="gl-kicker">Order {order.receipt}</span>
        {order.custom && <span className="gl-kicker">· Custom</span>}
      </div>
      <h1>{order.item}</h1>
      <p className="rs-muted" style={{ margin: "4px 0 0" }}>
        {order.buyer} · {order.variant}
      </p>
    </div>
  );
}

function PhoneOrder({
  order,
  state,
  view,
  next,
  tag,
  tone,
  sendTo,
}: {
  order: Order;
  state: SendState;
  view: "top" | "timeline";
  next: ReactNode;
  tag: string;
  tone?: "warn" | "ok";
  sendTo?: string;
}) {
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (view === "timeline" && page.current) page.current.scrollTop = page.current.scrollHeight;
  }, [view]);
  return (
    <div className="rs gl">
      <button type="button" className="gl-pin gl-pin--left" aria-label="Back">
        <ArrowLeftIcon />
      </button>
      <button type="button" className="gl-pin gl-pin--right" aria-label="More">
        <DotsThreeIcon weight="bold" />
      </button>
      <div className="gl-page" ref={page}>
        <div className="gl-hero">
          <Mockup picture={order.hero} className="gl-hero__img" />
        </div>
        <div className="gl-sheet" style={{ paddingBottom: 40 }}>
          <Head order={order} tag={tag} tone={tone} />
          {next}
          <div className="gl-panel">
            <Timeline order={order} state={state} sendTo={sendTo} />
          </div>
        </div>
      </div>
    </div>
  );
}

const TAG: Record<SendState, { tag: string; tone?: "warn" | "ok" }> = {
  draft: { tag: "Send shipped note" },
  approved: { tag: "Sending shipped note" },
  sent: { tag: "Shipped", tone: "ok" },
  offline: { tag: "Sending shipped note", tone: "warn" },
  failed: { tag: "Shipped note not sent", tone: "warn" },
};

export function Regular({ state, view = "timeline" }: { state: SendState; view?: "top" | "timeline" }) {
  return <PhoneOrder order={MEAGAN} state={state} view={view} next={<NextRegular />} {...TAG[state]} />;
}

export function ShipBy({ view }: { view: "top" | "timeline" }) {
  return (
    <PhoneOrder
      order={SARAH}
      state="draft"
      view={view}
      next={<NextShipBy />}
      tag="Ship-by date at risk"
      tone="warn"
      sendTo={`${S}/approved`}
    />
  );
}

export function Custom({ state, view = "timeline" }: { state: SendState; view?: "top" | "timeline" }) {
  const sent = state === "sent";
  return (
    <PhoneOrder
      order={HANNAH}
      state={state}
      view={view}
      next={<NextCustom />}
      tag={sent ? "Waiting for Hannah" : "Send proof 1"}
      sendTo={`${S}/custom-sent`}
    />
  );
}
