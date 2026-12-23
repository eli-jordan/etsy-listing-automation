import { createPortal } from "react-dom";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { RobotIcon } from "@phosphor-icons/react/dist/csr/Robot";
import { ShoppingBagIcon } from "@phosphor-icons/react/dist/csr/ShoppingBag";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { client } from "../../api/client";
import {
  type Classification,
  orderImageUrl,
  type OrderPage,
  type TimelineEntry,
} from "../../api/orders";
import { Lightbox, type LightboxItem } from "../../components/Lightbox";
import { ReplyReading } from "../followUps/ReplyReading";
import { useAppConfig } from "../../api/appConfig";
import { etsyConversationUrl } from "./links";
import { PlacedTag } from "./MessageKind";
import { DeliveredLine } from "./Outgoing";
import { ConfirmCorrection, NotRightMenu } from "./NotRight";
import { dayHeading, timeOfDay } from "./orderText";
import { useReceiptAction } from "./useOrderPage";
import { BUYER_TINT, CHIP, LINK, MESSAGE, READING_ACTION, READING_ROW } from "./ui";
import { Segmented } from "../../components/ui/Segmented";
import { ErrorText } from "../../components/ui/ErrorText";

type Filter = "all" | "messages" | "app";

/** The messages the extension sent, by message id: when each was approved and sent. */
type Delivered = Map<string, OrderPage["delivered"][number]>;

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

const ICON_KIND: Record<string, string> = {
  warning:
    "bg-[color-mix(in_srgb,var(--color-warning)_30%,transparent)] text-base text-warning-ink",
  order: "bg-[color-mix(in_srgb,var(--color-accent-2)_25%,transparent)] text-base text-text",
  buyer_message: "bg-accent-200 text-sm font-bold text-accent-800",
  seller_message: "bg-text text-sm font-bold text-bg",
};
const ICON_OTHER = "bg-neutral-200 text-base text-ink-muted";

/** Where the timeline sits: the desktop's side column, down to the window's edge (a fixed height
 * once a narrow window stacks it), or a phone's page, at its full length. */
type TimelinePlace = "desktop" | "phone";

const SCROLL: Record<TimelinePlace, string> = {
  desktop:
    "h-[420px] two-columns:h-auto two-columns:min-h-[min(360px,55vh)] two-columns:flex-1 two-columns:pb-4",
  phone: "",
};

/** An order with nothing to press in its timeline still scrolls from the keyboard. */
const KEYBOARD_SCROLL = { role: "region", "aria-label": "Timeline entries", tabIndex: 0 };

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
    <p
      className={`mx-0 mt-[4px] mb-0 text-md font-semibold ${entry.kind === "warning" ? "text-warning-ink" : ""}`}
    >
      {entry.title_link ? (
        <a className={LINK} href={entry.title_link} target="_blank" rel="noreferrer">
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
  rerun,
  versionLabels,
  delivered,
}: {
  entry: TimelineEntry;
  receipt: number;
  rerun: boolean;
  versionLabels: Record<string, string>;
  delivered: Delivered;
}) {
  const sent = delivered.get(entry.id);
  const versions = entry.versions ?? [];
  const photos = entry.photos ?? [];
  const [open, setOpen] = useState<number | null>(null);
  const [actualSize, setActualSize] = useState(false);
  const pictures: (LightboxItem & { thumbnail: string; alt: string })[] = [
    ...versions.map((id) => ({ path: `versions/${id}.png`, alt: versionLabels[id] ?? id })),
    ...photos,
  ].map(({ path, alt }) => {
    const thumbnail = orderImageUrl(receipt, path, "thumbnail");
    return {
      id: path,
      label: alt,
      alt,
      url: orderImageUrl(receipt, path, "editor"),
      fullUrl: orderImageUrl(receipt, path),
      placeholderUrl: thumbnail,
      thumbnail,
    };
  });
  return (
    <li className="ox-tl__item relative grid grid-cols-[28px_1fr] gap-[10px] pb-3 before:absolute before:top-[30px] before:bottom-[2px] before:left-[13.5px] before:w-[1px] before:bg-divider before:content-[''] last:before:hidden">
      <span
        className={`grid h-[28px] w-[28px] place-items-center rounded-[50%] ${ICON_KIND[entry.kind] ?? ICON_OTHER}`}
      >
        <Icon entry={entry} />
      </span>
      <div className="min-w-0">
        <div className="flex items-baseline gap-[8px] text-sm">
          <span className="font-semibold">{entry.who}</span>
          <span className="text-ink-soft [font-variant-numeric:tabular-nums]">
            {entry.time_known === false ? "Time unavailable" : timeOfDay(entry.at)}
          </span>
          {entry.at_checkout && <span className="tag">Before the order</span>}
          {entry.tag && !entry.placed && <span className="tag">{entry.tag}</span>}
        </div>
        {entry.message && (
          <p
            className={`${MESSAGE} mx-0 mt-[4px] mb-0 text-md ${entry.kind === "buyer_message" ? BUYER_TINT : "bg-neutral-100"}`}
          >
            {entry.message}
          </p>
        )}
        {sent && <DeliveredLine approvedAt={sent.approved_at} sentAt={sent.sent_at} />}
        {entry.title && <TimelineTitle entry={entry} />}
        {entry.detail && (
          <p className="mx-0 mt-[2px] mb-0 text-sm text-ink-muted">{entry.detail}</p>
        )}
        {entry.link && (
          <a className={`${LINK} mt-[4px]`} href={entry.link} target="_blank" rel="noreferrer">
            <ArrowSquareOutIcon aria-hidden="true" /> Open agent session
          </a>
        )}
        {pictures.length > 0 && (
          <div className="mt-[6px] flex gap-[6px]">
            {pictures.map((picture, index) => (
              <button
                key={picture.id}
                type="button"
                className="group flex cursor-zoom-in flex-col gap-[3px] p-0 text-left text-accent-700 [border:0] [background:none] [font:600_11.5px_var(--font-body)]"
                title={`View ${picture.alt} full size`}
                aria-label={`View ${picture.alt} full size`}
                onClick={() => setOpen(index)}
              >
                <img
                  className="block h-[76px] w-[76px] rounded-sm bg-neutral-200 object-contain group-hover:[outline:2px_solid_var(--color-accent)]"
                  src={picture.thumbnail}
                  alt={picture.alt}
                />
                {photos.some((photo) => photo.path === picture.id) && entry.kind === "app" && (
                  <span className="max-w-[76px] group-hover:underline">{picture.alt}</span>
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
        {entry.placed && <PlacedTag placed={entry.placed} receipt={receipt} message={entry.id} />}
        {entry.reading && rerun && (
          <Classified
            receipt={receipt}
            message={entry.id}
            classified={entry.reading.classification}
            action={entry.reading.action ?? undefined}
          />
        )}
      </div>
    </li>
  );
}

/** A buyer message's chip and what it did, and **Not right?**: the seller picks what it really
 * was and confirms before the order re-runs as that (interactions, *Timeline*). */
function Classified({
  receipt,
  message,
  classified,
  action,
}: {
  receipt: number;
  message: string;
  classified: Classification;
  action: string | undefined;
}) {
  const [chosen, setChosen] = useState<Classification | null>(null);
  const { run, busy, refusal } = useReceiptAction(receipt);
  const confirm = (classification: Classification) =>
    void run(() =>
      client.POST("/api/orders/{receipt}/messages/{message}/classification", {
        params: { path: { receipt, message } },
        body: { classification },
      }),
    ).then(() => setChosen(null));
  const others = (Object.keys(CLASSIFIED) as Classification[])
    .filter((c) => c !== classified)
    .map((c) => ({ value: c, label: CLASSIFIED[c] }));
  return (
    <div className={READING_ROW}>
      <span className={CHIP[classified]}>{CLASSIFIED[classified]}</span>
      {chosen === null && action && <span className={READING_ACTION}>→ {action}</span>}
      {chosen !== null && (
        <ConfirmCorrection
          says={`→ Re-run as ${CLASSIFIED[chosen].toLowerCase()}: the order updates when you confirm.`}
          busy={busy}
          onConfirm={() => confirm(chosen)}
          onCancel={() => setChosen(null)}
        />
      )}
      {chosen === null && <NotRightMenu choices={others} onPick={setChosen} />}
      {refusal && <ErrorText>{refusal}</ErrorText>}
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

/** Etsy messages and the app's steps in time order, in their own scroll area that opens at
 * the newest entry, with ``outgoing`` (the message to send) last. Without ``rerun`` (a regular
 * order) a buyer message's reading can't be re-run. */
export function Timeline({
  entries,
  receipt,
  conversationId,
  rerun,
  versionLabels,
  place,
  delivered = [],
  outgoing = null,
}: {
  entries: TimelineEntry[];
  receipt: number;
  conversationId: number | null | undefined;
  rerun: boolean;
  /** Version id → its name on the page. */
  versionLabels: Record<string, string>;
  place: TimelinePlace;
  delivered?: OrderPage["delivered"];
  outgoing?: ReactNode;
}) {
  const sent: Delivered = new Map(delivered.map((d) => [d.message_id, d]));
  const sending = Boolean(outgoing);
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
  }, [filter, events.length, sending]);

  return (
    <>
      <div className="@container flex flex-none flex-wrap items-center gap-2 phone:gap-y-[6px]">
        <h2 className="m-0 font-heading text-lg [font-weight:var(--font-heading-weight)]">
          Timeline
        </h2>
        <Segmented
          label="Show"
          value={filter}
          options={FILTERS.map(({ key, label }) => ({ value: key, label }))}
          onChange={setFilter}
        />
        {thread !== null && (
          <a
            className={`${LINK} ml-auto phone:hidden`}
            href={etsyConversationUrl(thread)}
            target="_blank"
            rel="noreferrer"
            aria-label="Open conversation on Etsy"
          >
            <ArrowSquareOutIcon aria-hidden="true" />{" "}
            <span className="@max-[450px]:hidden">Open conversation on Etsy</span>
            <span className="hidden @max-[450px]:inline">Conversation</span>
          </a>
        )}
      </div>
      <div
        className={`ox-tl-scroll relative flex flex-col overflow-auto pr-[4px] ${SCROLL[place]}`}
        data-testid="timeline-scroll"
        {...(place === "desktop" && KEYBOARD_SCROLL)}
        ref={scroller}
        onScroll={(e) => setOlder(olderHidden(e.currentTarget))}
      >
        {older && (
          <span className="sticky top-0 z-[1] mx-auto mt-0 mb-[4px] block w-max rounded-pill bg-neutral-300 px-[10px] py-[2px] text-xs text-ink-muted [box-shadow:var(--shadow-sm)]">
            Scroll up for older
          </span>
        )}
        <ol className="m-0 list-none px-0 pt-[16px] pb-0">
          {days.map(({ day, id, entries }) => (
            <li key={id} className="not-first:mt-3">
              <span className="ox-tl__date eyebrow mx-0 mt-0 mb-2 ml-[38px] block">{day}</span>
              <ol className="m-0 list-none p-0">
                {entries.map((entry) => (
                  <TimelineItem
                    key={entry.id}
                    entry={entry}
                    receipt={receipt}
                    rerun={rerun}
                    versionLabels={versionLabels}
                    delivered={sent}
                  />
                ))}
              </ol>
            </li>
          ))}
          {filter !== "app" && outgoing && (
            <li className="mt-3">
              <ol className="m-0 list-none p-0">{outgoing}</ol>
            </li>
          )}
        </ol>
      </div>
    </>
  );
}
