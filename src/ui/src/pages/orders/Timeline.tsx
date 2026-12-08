import { createPortal } from "react-dom";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { RobotIcon } from "@phosphor-icons/react/dist/csr/Robot";
import { ShoppingBagIcon } from "@phosphor-icons/react/dist/csr/ShoppingBag";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useLayoutEffect, useRef, useState } from "react";
import {
  type Classification,
  orderImageUrl,
  type OrderPage,
  reclassifyMessage,
  type TimelineEntry,
} from "../../api/orders";
import { Lightbox, type LightboxItem } from "../../components/Lightbox";
import { ReplyReading } from "../followUps/ReplyReading";
import { useAppConfig } from "../../api/appConfig";
import { etsyConversationUrl } from "./links";
import { PlacedTag } from "./MessageKind";
import { menuDirection } from "./timelineMenu";
import { dayHeading, timeOfDay } from "./orderText";
import type { OrderActions } from "./useOrderPage";

type Filter = "all" | "messages" | "app";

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

function isMessage(entry: TimelineEntry): boolean {
  return entry.kind === "buyer_message" || entry.kind === "seller_message";
}

function Icon({ entry }: { entry: TimelineEntry }) {
  switch (entry.icon) {
    case "buyer":
      return <>{entry.who[0]}</>;
    case "seller":
      return <StorefrontIcon aria-hidden="true" />;
    case "etsy":
      return <ShoppingBagIcon aria-hidden="true" />;
    case "warning":
      return <WarningIcon weight="fill" aria-hidden="true" />;
    default:
      return <RobotIcon aria-hidden="true" />;
  }
}

function TimelineTitle({ entry }: { entry: TimelineEntry }) {
  return (
    <p className="ox-tl__title">
      {entry.title_link ? (
        <a className="ox-link" href={entry.title_link} target="_blank" rel="noreferrer">
          {entry.title}
        </a>
      ) : (
        entry.title
      )}
    </p>
  );
}

function TimelineItem({
  entry,
  receipt,
  act,
  onTagged,
}: {
  entry: TimelineEntry;
  receipt: number;
  act: OrderActions | null;
  onTagged: (() => void) | undefined;
}) {
  const versions = entry.versions ?? [];
  const photos = entry.photos ?? [];
  const [open, setOpen] = useState<number | null>(null);
  const [actualSize, setActualSize] = useState(false);
  const pictures: (LightboxItem & { thumbnail: string; alt: string })[] = [
    ...versions.map((id) => ({ path: `versions/${id}.png`, alt: id })),
    ...photos,
  ].map(({ path, alt }) => ({
    id: path,
    label: alt,
    alt,
    url: orderImageUrl(receipt, path),
    thumbnail: orderImageUrl(receipt, path, "thumbnail"),
  }));
  return (
    <li className={`ox-tl__item ox-tl__item--${entry.kind}`}>
      <span className="ox-tl__icon">
        <Icon entry={entry} />
      </span>
      <div className="ox-tl__body">
        <div className="ox-tl__head">
          <span className="ox-tl__who">{entry.who}</span>
          <span className="co-muted co-num">
            {entry.time_known === false ? "Time unavailable" : timeOfDay(entry.at)}
          </span>
          {entry.at_checkout && <span className="tag">Before the order</span>}
          {entry.tag && !entry.placed && <span className="tag">{entry.tag}</span>}
        </div>
        {entry.message && <p className="ox-tl__msg">{entry.message}</p>}
        {entry.title && <TimelineTitle entry={entry} />}
        {entry.detail && <p className="ox-tl__detail">{entry.detail}</p>}
        {entry.link && (
          <a className="ox-link ox-tl__session" href={entry.link} target="_blank" rel="noreferrer">
            <ArrowSquareOutIcon aria-hidden="true" /> Open agent session
          </a>
        )}
        {pictures.length > 0 && (
          <div className="ox-tl__imgs">
            {pictures.map((picture, index) => (
              <button
                key={picture.id}
                type="button"
                className="ox-tl__img"
                title={`View ${picture.alt} full size`}
                aria-label={`View ${picture.alt} full size`}
                onClick={() => setOpen(index)}
              >
                <img src={picture.thumbnail} alt={picture.alt} />
                {photos.some((photo) => photo.path === picture.id) && entry.kind === "app" && (
                  <span className="ox-tl__img-label">{picture.alt}</span>
                )}
              </button>
            ))}
          </div>
        )}
        {open !== null &&
          pictures[open] &&
          createPortal(
            <Lightbox
              items={pictures}
              index={open}
              actualSize={actualSize}
              onActualSizeChange={setActualSize}
              onIndexChange={setOpen}
              onClose={() => setOpen(null)}
            />,
            document.body,
          )}
        {entry.reply_reading && <ReplyReading reading={entry.reply_reading} />}
        {entry.placed && onTagged && (
          <PlacedTag
            placed={entry.placed}
            receipt={receipt}
            message={entry.id}
            onTagged={onTagged}
          />
        )}
        {entry.reading && act && (
          <Classified
            classified={entry.reading.classification}
            action={entry.reading.action ?? undefined}
            onRerun={(c) => act(() => reclassifyMessage(receipt, entry.id, c))}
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

/** Whether the first day's heading is scrolled out of view: the list's own top padding can
 * scroll a few pixels when every entry fits. */
function olderHidden(scroller: HTMLElement): boolean {
  const first = scroller.querySelector(".ox-tl__date");
  if (first === null) return false;
  return first.getBoundingClientRect().top < scroller.getBoundingClientRect().top;
}

function groupDays(entries: TimelineEntry[]) {
  const groups: { day: string; id: string; entries: TimelineEntry[] }[] = [];
  for (const entry of entries) {
    const day = dayHeading(entry.at);
    const previous = groups.at(-1);
    if (previous?.day === day) previous.entries.push(entry);
    else groups.push({ day, id: entry.id, entries: [entry] });
  }
  return groups;
}

/** A custom order's timeline: the receipt's one timeline, as the server merged it. */
export function TimelinePanel({
  page,
  act,
  onTagged,
}: {
  page: OrderPage;
  act: OrderActions;
  onTagged: () => void;
}) {
  return (
    <Timeline
      entries={page.entries}
      receipt={page.order.receipt}
      conversationId={page.conversation_id}
      act={act}
      onTagged={onTagged}
    />
  );
}

/** Etsy messages and the app's steps in time order, in their own scroll area that opens at
 * the newest entry. Without ``act`` a buyer message's reading can't be re-run; without
 * ``onTagged`` a seller message's tag can't be corrected. */
export function Timeline({
  entries,
  receipt,
  conversationId,
  act,
  onTagged,
}: {
  entries: TimelineEntry[];
  receipt: number;
  conversationId: number | null | undefined;
  act: OrderActions | null;
  onTagged?: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [older, setOlder] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const { simulator } = useAppConfig();
  const thread = conversationId ?? (simulator ? receipt : null);
  const events = entries.filter(
    (e) => !e.hidden && (filter === "all" || (filter === "messages") === isMessage(e)),
  );
  const days = groupDays(events);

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
        {thread !== null && (
          <a
            className="ox-link"
            href={etsyConversationUrl(thread)}
            target="_blank"
            rel="noreferrer"
          >
            <ArrowSquareOutIcon aria-hidden="true" /> Open conversation on Etsy
          </a>
        )}
      </div>
      <div
        className="ox-tl-scroll"
        data-testid="timeline-scroll"
        ref={scroller}
        onScroll={(e) => setOlder(olderHidden(e.currentTarget))}
      >
        {older && <span className="ox-tl-older">Scroll up for older</span>}
        <ol className="ox-tl">
          {days.map(({ day, id, entries }) => (
            <li key={id} className="ox-tl__day">
              <span className="ox-tl__date">{day}</span>
              <ol>
                {entries.map((entry) => (
                  <TimelineItem
                    key={entry.id}
                    entry={entry}
                    receipt={receipt}
                    act={act}
                    onTagged={onTagged}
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
