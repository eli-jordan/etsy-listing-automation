import { createPortal } from "react-dom";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { RobotIcon } from "@phosphor-icons/react/dist/csr/Robot";
import { ShoppingBagIcon } from "@phosphor-icons/react/dist/csr/ShoppingBag";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useLayoutEffect, useRef, useState } from "react";
import { client } from "../../api/client";
import { type Classification, orderImageUrl, type TimelineEntry } from "../../api/orders";
import { Lightbox, type LightboxItem } from "../../components/Lightbox";
import { ReplyReading } from "../followUps/ReplyReading";
import { useAppConfig } from "../../api/appConfig";
import { etsyConversationUrl } from "./links";
import { PlacedTag } from "./MessageKind";
import { ConfirmCorrection, NotRightMenu } from "./NotRight";
import { dayHeading, timeOfDay } from "./orderText";
import type { OrderActions } from "./useOrderPage";
import { BUYER_TINT, CHIP, LINK, MESSAGE, READING_ACTION, READING_ROW } from "./ui";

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

const ICON_KIND: Record<string, string> = {
  warning:
    "bg-[color-mix(in_srgb,var(--color-warning)_30%,transparent)] text-[15px] text-warning-ink",
  order: "bg-[color-mix(in_srgb,var(--color-accent-2)_25%,transparent)] text-[15px] text-text",
  buyer_message: "bg-accent-200 text-[12px] font-bold text-accent-800",
  seller_message: "bg-text text-[12px] font-bold text-bg",
};
const ICON_OTHER = "bg-neutral-200 text-[15px] text-ink-70";

/** Where the timeline sits: the desktop's side panel, which stacks in a narrow window; the
 * phone's on its side, a fixed height beside the design; or the upright phone's drawer. */
export type TimelinePlace = "desktop" | "phone" | "drawer";

const PLACE: Record<TimelinePlace, { bar: string; scroll: string }> = {
  desktop: {
    bar: "",
    scroll:
      "min-h-0 flex-1 [@media(max-width:1100px)]:h-[420px] [@media(max-width:1100px)]:flex-none",
  },
  phone: { bar: "", scroll: "min-h-0 flex-1 phone-landscape:h-[250px] phone-landscape:flex-none" },
  drawer: {
    bar: "pr-8",
    // The browser checks touch-action only up to the scroll container.
    scroll: "min-h-0 flex-1 [border-top:1px_solid_var(--color-divider)] [touch-action:inherit]",
  },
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
    <p
      className={`mx-0 mt-[4px] mb-0 text-[13.5px] font-semibold ${entry.kind === "warning" ? "text-warning-ink" : ""}`}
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
    <li className="ox-tl__item relative grid grid-cols-[28px_1fr] gap-[10px] pb-3 before:absolute before:top-[30px] before:bottom-[2px] before:left-[13.5px] before:w-[1px] before:bg-divider before:content-[''] last:before:hidden">
      <span
        className={`grid h-[28px] w-[28px] place-items-center rounded-[50%] ${ICON_KIND[entry.kind] ?? ICON_OTHER}`}
      >
        <Icon entry={entry} />
      </span>
      <div className="min-w-0">
        <div className="flex items-baseline gap-[8px] text-[12.5px]">
          <span className="font-semibold">{entry.who}</span>
          <span className="text-ink-60 [font-variant-numeric:tabular-nums]">
            {entry.time_known === false ? "Time unavailable" : timeOfDay(entry.at)}
          </span>
          {entry.at_checkout && <span className="tag">Before the order</span>}
          {entry.tag && !entry.placed && <span className="tag">{entry.tag}</span>}
        </div>
        {entry.message && (
          <p
            className={`${MESSAGE} mx-0 mt-[4px] mb-0 text-[13.5px] ${entry.kind === "buyer_message" ? BUYER_TINT : "bg-neutral-100"}`}
          >
            {entry.message}
          </p>
        )}
        {entry.title && <TimelineTitle entry={entry} />}
        {entry.detail && (
          <p className="mx-0 mt-[2px] mb-0 text-[12.5px] text-ink-65">{entry.detail}</p>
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
            onRerun={(classification) =>
              act(() =>
                client.POST("/api/orders/{receipt}/messages/{message}/classification", {
                  params: { path: { receipt, message: entry.id } },
                  body: { classification },
                }),
              )
            }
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
  const [chosen, setChosen] = useState<Classification | null>(null);
  const [sending, setSending] = useState(false);
  const confirm = (classification: Classification) => {
    if (sending) return;
    setSending(true);
    void onRerun(classification)
      .then(() => setChosen(null))
      .finally(() => setSending(false));
  };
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
          busy={sending}
          onConfirm={() => confirm(chosen)}
          onCancel={() => setChosen(null)}
        />
      )}
      {chosen === null && <NotRightMenu choices={others} onPick={setChosen} />}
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
 * the newest entry. Without ``act`` a buyer message's reading can't be re-run; without
 * ``onTagged`` a seller message's tag can't be corrected. */
export function Timeline({
  entries,
  receipt,
  conversationId,
  act,
  onTagged,
  place,
}: {
  entries: TimelineEntry[];
  receipt: number;
  conversationId: number | null | undefined;
  act: OrderActions | null;
  onTagged?: () => void;
  place: TimelinePlace;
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
      <div
        className={`flex flex-none flex-wrap items-center gap-2 phone:gap-y-[6px] ${PLACE[place].bar}`}
      >
        <h2 className="m-0 font-heading text-[17px] [font-weight:var(--font-heading-weight)]">
          Timeline
        </h2>
        <div className="seg" role="radiogroup" aria-label="Show">
          {FILTERS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={filter === key}
              className={`seg-opt px-[9px] py-[3px] text-[12px] ${filter === key ? "seg-opt--on" : ""}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
        {thread !== null && (
          <a
            className={`${LINK} ml-auto`}
            href={etsyConversationUrl(thread)}
            target="_blank"
            rel="noreferrer"
          >
            <ArrowSquareOutIcon aria-hidden="true" /> Open conversation on Etsy
          </a>
        )}
      </div>
      <div
        className={`ox-tl-scroll relative flex flex-col overflow-auto pr-[4px] ${PLACE[place].scroll}`}
        data-testid="timeline-scroll"
        ref={scroller}
        onScroll={(e) => setOlder(olderHidden(e.currentTarget))}
      >
        {older && (
          <span className="sticky top-0 z-[1] mx-auto mt-0 mb-[4px] block w-max rounded-pill bg-neutral-300 px-[10px] py-[2px] text-[11px] text-ink-65 [box-shadow:var(--shadow-sm)]">
            Scroll up for older
          </span>
        )}
        <ol className="m-0 list-none px-0 pt-[16px] pb-0">
          {days.map(({ day, id, entries }) => (
            <li key={id} className="not-first:mt-3">
              <span className="ox-tl__date mx-0 mt-0 mb-2 ml-[38px] block text-[11px] font-bold tracking-[0.06em] text-ink-55 uppercase">
                {day}
              </span>
              <ol className="m-0 list-none p-0">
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
