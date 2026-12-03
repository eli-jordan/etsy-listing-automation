import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { RobotIcon } from "@phosphor-icons/react/dist/csr/Robot";
import { ShoppingBagIcon } from "@phosphor-icons/react/dist/csr/ShoppingBag";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  type Classification,
  orderImageUrl,
  type OrderEvent,
  type OrderPage,
  reclassifyMessage,
} from "../../api/orders";
import { etsyOrderUrl } from "./links";
import { buyerName, dayHeading, timeOfDay } from "./orderText";
import { classificationOf, readingOf } from "./tools";
import type { OrderActions } from "./useOrderPage";

type Filter = "all" | "messages" | "app";
type Payload = OrderEvent["payload"];

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "messages", label: "Messages" },
  { key: "app", label: "App" },
];

const CLASSIFIED: Record<Classification, string> = {
  changes: "Changes requested",
  approval: "Approval",
  question: "Question",
  note: "Note, no reply needed",
};

function text(payload: Payload, key: string): string | undefined {
  const value = payload[key];
  return typeof value === "string" && value !== "" ? value : undefined;
}

function list(payload: Payload, key: string): string[] {
  const value = payload[key];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function isMessage(event: OrderEvent): boolean {
  return event.kind === "buyer_message" || event.kind === "seller_message";
}

/** Status changes show in the head, and silent changes (a mockup nudge) nowhere; a finished
 * run's progress lines fold into its summary. A session's entry marks its start, so its lines
 * stay. A classify run's reading shows under the buyer's message it reads. */
function shownEvents(events: OrderEvent[]): OrderEvent[] {
  const ended = new Set(
    events
      .filter((e) => e.kind === "agent_run" && e.payload.outcome !== "interactive")
      .map((e) => e.payload.run),
  );
  return events.filter(
    (e) =>
      e.kind !== "status" &&
      e.kind !== "changed" &&
      !(e.kind === "app" && text(e.payload, "step") && ended.has(e.payload.run)) &&
      !(e.kind === "app" && e.payload.classified !== undefined),
  );
}

function plural(count: number, one: string): string {
  return `${count} ${one}${count === 1 ? "" : "s"}`;
}

function orderDetail(payload: Payload): string {
  const photos = typeof payload.photos === "number" ? [plural(payload.photos, "photo")] : [];
  return [text(payload, "colour"), text(payload, "size"), ...photos].filter(Boolean).join(" · ");
}

function runTitle(payload: Payload): string {
  const outcome = text(payload, "outcome");
  if (outcome === "interactive") return "Design session opened in T3 Code";
  if (outcome === "asking") return "Design agent run stopped to ask a question";
  if (payload.job === "classify")
    return outcome === "completed"
      ? "Design agent read the buyer's message"
      : "Design agent couldn't read the buyer's message";
  if (outcome && outcome !== "completed" && outcome !== "finished")
    return "Design agent run failed";
  return `Design agent run · ${plural(list(payload, "versions").length, "version")}`;
}

function runDetail(payload: Payload): string | undefined {
  const spend = typeof payload.spend === "number" ? `$${payload.spend.toFixed(2)}` : undefined;
  const parts = [text(payload, "summary") ?? text(payload, "error"), spend].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/** A photo the buyer sent in Etsy Messages, and the one it replaced. */
function sentPhotos(payload: Payload): [string, string][] {
  const sent = text(payload, "photo");
  if (!sent) return [];
  const replaced = text(payload, "replaced");
  const shown: [string, string][] = [[sent, "The photo the buyer sent"]];
  return replaced ? [...shown, [replaced, "The photo it replaced"]] : shown;
}

interface Shown {
  who: string;
  icon: ReactNode;
  title: string | undefined;
  message: string | undefined;
  detail: string | undefined;
  versions: string[];
}

const APP: Shown = {
  who: "App",
  icon: <RobotIcon aria-hidden="true" />,
  title: undefined,
  message: undefined,
  detail: undefined,
  versions: [],
};

function describe(event: OrderEvent, page: OrderPage): Shown {
  const p = event.payload;
  const buyer = buyerName(page.order.buyer_first_name);
  const version = text(p, "version");
  switch (event.kind) {
    case "buyer_message":
      return { ...APP, who: buyer, icon: buyer[0], message: text(p, "text") };
    case "seller_message":
      return {
        ...APP,
        who: "You",
        icon: <StorefrontIcon aria-hidden="true" />,
        message: text(p, "text"),
        versions: list(p, "versions"),
      };
    case "order":
      return {
        ...APP,
        who: "Etsy",
        icon: <ShoppingBagIcon aria-hidden="true" />,
        title: text(p, "title") ?? "Order placed",
        detail: orderDetail(p),
      };
    case "agent_run":
      return { ...APP, title: runTitle(p), detail: runDetail(p), versions: list(p, "versions") };
    case "warning":
      return {
        ...APP,
        icon: <WarningIcon weight="fill" aria-hidden="true" />,
        title: text(p, "title"),
        detail: text(p, "detail"),
      };
    default:
      return {
        ...APP,
        title: text(p, "title") ?? text(p, "step") ?? text(p, "note"),
        detail: text(p, "detail"),
        versions: version ? [version] : [],
      };
  }
}

function TimelineItem({
  event,
  page,
  events,
  act,
}: {
  event: OrderEvent;
  page: OrderPage;
  events: OrderEvent[];
  act: OrderActions;
}) {
  const shown = describe(event, page);
  const link = event.kind === "agent_run" ? text(event.payload, "link") : undefined;
  const classified = event.kind === "buyer_message" ? classificationOf(event, events) : undefined;
  const reading = readingOf(event, events);
  const action = reading.reclassified === undefined ? text(reading, "action") : undefined;
  const photos = sentPhotos(event.payload);
  return (
    <li className={`ox-tl__item ox-tl__item--${event.kind}`}>
      <span className="ox-tl__icon">{shown.icon}</span>
      <div className="ox-tl__body">
        <div className="ox-tl__head">
          <span className="ox-tl__who">{shown.who}</span>
          <span className="co-muted co-num">{timeOfDay(event.at)}</span>
          {event.payload.at_checkout === true && <span className="tag">Before the order</span>}
        </div>
        {shown.message && <p className="ox-tl__msg">{shown.message}</p>}
        {shown.title && <p className="ox-tl__title">{shown.title}</p>}
        {shown.detail && <p className="ox-tl__detail">{shown.detail}</p>}
        {link && (
          <a className="ox-link ox-tl__session" href={link} target="_blank" rel="noreferrer">
            <ArrowSquareOutIcon aria-hidden="true" /> Open agent session
          </a>
        )}
        {shown.versions.length > 0 && !page.order.buyer_data_deleted_at && (
          <div className="ox-tl__imgs">
            {shown.versions.map((id) => (
              <img
                key={id}
                src={orderImageUrl(page.order.receipt, `versions/${id}.png`, "thumbnail")}
                alt=""
              />
            ))}
          </div>
        )}
        {photos.length > 0 && !page.order.buyer_data_deleted_at && (
          <div className="ox-tl__imgs">
            {photos.map(([path, alt]) => (
              <img
                key={path}
                src={orderImageUrl(page.order.receipt, path, "thumbnail")}
                alt={alt}
              />
            ))}
          </div>
        )}
        {classified && (
          <Classified
            classified={classified}
            action={action}
            onRerun={(c) => act(() => reclassifyMessage(page.order.receipt, event.id, c))}
          />
        )}
      </div>
    </li>
  );
}

/** A buyer message's chip and what it did, and **Not right?**: the seller picks what it really
 * was and confirms before the order re-runs as that (interactions, *Timeline*). */
function Classified({
  classified,
  action,
  onRerun,
}: {
  classified: Classification;
  action: string | undefined;
  onRerun: (classification: Classification) => Promise<string>;
}) {
  const [menu, setMenu] = useState<"down" | "up" | null>(null);
  const [chosen, setChosen] = useState<Classification | null>(null);
  const [sending, setSending] = useState(false);
  const confirm = (classification: Classification) => {
    if (sending) return;
    setSending(true);
    void onRerun(classification)
      .then(() => setChosen(null))
      .finally(() => setSending(false));
  };
  const others = (Object.keys(CLASSIFIED) as Classification[]).filter((c) => c !== classified);
  return (
    <div className="ox-tl__class">
      <span className={`ox-chip ox-chip--${classified}`}>{CLASSIFIED[classified]}</span>
      {chosen === null && action && <span className="ox-tl__action">→ {action}</span>}
      {chosen !== null && (
        <>
          <span className="ox-tl__action">
            {`→ Re-run as ${CLASSIFIED[chosen].toLowerCase()}: the order updates when you confirm.`}
          </span>
          <button
            type="button"
            className="btn btn-primary"
            disabled={sending}
            onClick={() => confirm(chosen)}
          >
            Confirm
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setChosen(null)}>
            Cancel
          </button>
        </>
      )}
      {chosen === null && (
        <span className="row-menu ox-tl__fix">
          <button
            type="button"
            className="ox-link"
            aria-haspopup="menu"
            aria-expanded={menu !== null}
            onClick={(e) => setMenu(menu === null ? menuDirection(e.currentTarget) : null)}
          >
            Not right?
          </button>
          {menu && (
            <span
              className={
                menu === "up"
                  ? "row-menu__panel ox-tl__menu ox-tl__menu--up"
                  : "row-menu__panel ox-tl__menu"
              }
              role="menu"
            >
              {others.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="menuitem"
                  className="row-menu__item"
                  onClick={() => {
                    setChosen(c);
                    setMenu(null);
                  }}
                >
                  Mark as {CLASSIFIED[c].toLowerCase()}
                </button>
              ))}
            </span>
          )}
        </span>
      )}
    </div>
  );
}

const MENU_HEIGHT = 140;

/** Up when the menu would run past the bottom of the timeline's scroll area. */
function menuDirection(button: HTMLElement): "down" | "up" {
  const area = button.closest(".ox-tl-scroll");
  if (area === null) return "down";
  const room = area.getBoundingClientRect().bottom - button.getBoundingClientRect().bottom;
  return room < MENU_HEIGHT ? "up" : "down";
}

/** Whether the first day's heading is scrolled out of view: the list's own top padding can
 * scroll a few pixels when every entry fits. */
function olderHidden(scroller: HTMLElement): boolean {
  const first = scroller.querySelector(".ox-tl__date");
  if (first === null) return false;
  return first.getBoundingClientRect().top < scroller.getBoundingClientRect().top;
}

/** Etsy messages and the app's steps in time order, in their own scroll area that opens at
 * the newest entry. */
export function TimelinePanel({ page, act }: { page: OrderPage; act: OrderActions }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [older, setOlder] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const events = shownEvents(page.timeline).filter(
    (e) => filter === "all" || (filter === "messages") === isMessage(e),
  );
  const days = [...new Set(events.map((e) => dayHeading(e.at)))];

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
    setOlder(olderHidden(element));
  }, [filter, events.length]);

  return (
    <>
      <div className="ox-tl-bar">
        <h2>Timeline</h2>
        <div className="seg" role="radiogroup" aria-label="Show">
          {FILTERS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={filter === key}
              className={filter === key ? "seg-opt seg-opt--on" : "seg-opt"}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <a
          className="ox-link"
          href={etsyOrderUrl(page.order.receipt)}
          target="_blank"
          rel="noreferrer"
          title="Open the order on Etsy"
        >
          <ArrowSquareOutIcon aria-hidden="true" /> Etsy
        </a>
      </div>
      <div
        className="ox-tl-scroll"
        data-testid="timeline-scroll"
        ref={scroller}
        onScroll={(e) => setOlder(olderHidden(e.currentTarget))}
      >
        {older && <span className="ox-tl-older">Scroll up for older</span>}
        <ol className="ox-tl">
          {days.map((day) => (
            <li key={day} className="ox-tl__day">
              <span className="ox-tl__date">{day}</span>
              <ol>
                {events
                  .filter((e) => dayHeading(e.at) === day)
                  .map((e) => (
                    <TimelineItem
                      key={e.id}
                      event={e}
                      page={page}
                      events={page.timeline}
                      act={act}
                    />
                  ))}
              </ol>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
