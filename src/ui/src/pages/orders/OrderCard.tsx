import { Link, useNavigate } from "react-router-dom";
import type { OrderRow } from "../../api/orders";
import { useNow } from "../../hooks/useNow";
import { CARD_PICTURE, type CardGround, PictureCard } from "../../phone/PictureCard";
import { BrandIcon } from "./BrandIcon";
import {
  type CardLook,
  cardNote,
  cardTitle,
  carrier,
  lookOf,
  type Standing,
  standing,
} from "./cardText";
import { EXTEND } from "./extension";
import { orderActions, type ListActs } from "./orderSwipe";
import { OrderPicture } from "./OrderPicture";
import { buyerName, dayHeading, monthDay, relativeDay, UNKNOWN } from "./orderText";
import { reviewPath } from "./review";
import { WideStageChain } from "./StageChain";

const GROUND: Record<CardLook, CardGround> = {
  late: "late",
  warn: "warn",
  needs_you: "plain",
  waiting: "waiting",
  done: "done",
};

/** How the order stands against its ship-by date; late before it ships, it opens the order with
 * the date ready to move. */
function Stands({ row, stands }: { row: OrderRow; stands: Standing }) {
  if (!stands.late)
    return (
      <span className="mt-[3px] flex-none text-sm leading-[1.3] text-ink-soft">{stands.words}</span>
    );
  return (
    <Link
      className="relative z-[2] mt-[1px] flex-none rounded-pill bg-danger-700 px-2 py-[2px] text-sm leading-[1.3] font-bold text-[#fff] no-underline"
      to={`/orders/${row.receipt}?${EXTEND}`}
      title={row.ship_by_risk ?? "Move the ship-by date"}
      draggable={false}
    >
      {stands.words}
    </Link>
  );
}

const NAME = "inline-flex items-center gap-[4px]";
/** The sites' favicons in the page's browns, so they don't compete with the dates' own. */
const QUIET_ICONS =
  "[&_img]:size-[14px] [&_img]:[filter:grayscale(1)_sepia(0.8)_saturate(1.1)_brightness(0.62)]";

/** Who bought it on Etsy and who Printify ships it to: once when they are one person. */
function Names({ people: { buyer, recipient } }: { people: OrderRow["people"] }) {
  const line = `flex flex-wrap gap-x-[9px] text-md leading-[1.3] font-semibold ${QUIET_ICONS}`;
  if (buyer === recipient) return <span className={line}>{buyer ?? UNKNOWN}</span>;
  return (
    <span className={line}>
      <span className={NAME}>
        <BrandIcon brand="etsy" />
        <span className="sr-only">Etsy buyer</span> {buyer ?? UNKNOWN}
      </span>
      <span className={NAME}>
        <BrandIcon brand="printify" />
        <span className="sr-only">Recipient</span> {recipient ?? UNKNOWN}
      </span>
    </span>
  );
}

/** When it ships or shipped, and who carries it: the end of the line, so a long carrier gives way. */
function Ships({ row, now }: { row: OrderRow; now: number }) {
  const look = "min-w-0 overflow-hidden text-ellipsis [&>img]:mr-[2px]";
  if (row.shipped_at) {
    const by = carrier(row);
    return (
      <span className={look} title={`Shipped: ${dayHeading(row.shipped_at)}`}>
        <BrandIcon brand="printify" /> Shipped {monthDay(row.shipped_at)}
        {by && `, ${by}`}
      </span>
    );
  }
  if (row.printify_ships_at)
    return (
      <span
        className={look}
        title={`Printify expects to ship it: ${dayHeading(row.printify_ships_at)}`}
      >
        <BrandIcon brand="printify" /> Ships {relativeDay(row.printify_ships_at, now).toLowerCase()}
      </span>
    );
  return row.ship_by_risk ? (
    <span className={look} title="Printify gives no ship date">
      <BrandIcon brand="printify" /> No date
    </span>
  ) : null;
}

/** Etsy's ship-by date and Printify's, side by side: days from today until it ships, then dates. */
function Dates({ row }: { row: OrderRow }) {
  const now = useNow();
  const { ship_by, shipped_at } = row;
  if (!ship_by && !shipped_at) return null;
  return (
    <span className="mt-[5px] flex gap-[10px] text-sm leading-[1.3] whitespace-nowrap text-ink-muted [font-variant-numeric:tabular-nums] [@media(max-width:374px)]:gap-[6px] [@media(max-width:374px)]:text-[12px] [&_img]:inline-block [&_img]:size-[14px] [&_img]:align-[-2px]">
      {ship_by && (
        <span className="flex-none" title={`Etsy's ship-by date: ${dayHeading(ship_by)}`}>
          <BrandIcon brand="etsy" /> Due{" "}
          {shipped_at ? (
            monthDay(ship_by)
          ) : (
            <b className="font-bold text-text">{relativeDay(ship_by, now).toLowerCase()}</b>
          )}
        </span>
      )}
      <Ships row={row} now={now} />
    </span>
  );
}

/** A hyphen and a word joiner, so a wrapped title keeps "ship-by" on one line. */
const UNBROKEN_HYPHEN = "-\u2060";

/** One order on the phone as a card: its step or status as the title, then who, what, what's
 * next and the dates, over the stage chain. Swiped, it offers what its Next step can do from
 * the list; held, its menu. */
export function OrderCard({
  row,
  acts,
  onHold,
}: {
  row: OrderRow;
  acts: Omit<ListActs, "open" | "review">;
  onHold: (x: number, y: number) => void;
}) {
  const navigate = useNavigate();
  const open = () => navigate(`/orders/${row.receipt}`);
  const review = () => navigate(reviewPath(row.receipt));
  const title = cardTitle(row);
  const note = cardNote(row);
  const stands = standing(row);
  const who = buyerName(row.buyer_first_name) || `#${row.receipt}`;
  return (
    <PictureCard
      to={`/orders/${row.receipt}`}
      title={title.replaceAll("-", UNBROKEN_HYPHEN)}
      titleClassName={`[text-wrap:balance] ${row.group === "needs_you" ? "" : "text-ink-muted"}`}
      label={`${who}: ${title}`}
      aside={stands && <Stands row={row} stands={stands} />}
      ground={GROUND[lookOf(row)]}
      picture={<OrderPicture row={row} fill className={CARD_PICTURE} />}
      kind={{ custom: row.custom, label: row.custom ? "Custom" : "Regular" }}
      actions={orderActions(row, { ...acts, open, review })}
      onHold={onHold}
      foot={<WideStageChain stages={row.stages} waiting={row.group === "waiting"} />}
    >
      <Names people={row.people} />
      <span className="flex gap-[4px] text-sm leading-[1.3] whitespace-nowrap text-ink-muted">
        <span className="overflow-hidden text-ellipsis">{row.listing}</span>
        {row.variant && <span className="flex-none">· {row.variant}</span>}
      </span>
      {note && (
        <span
          className={`mt-[5px] line-clamp-2 text-md leading-[1.3] ${note.startsWith("“") ? "italic" : ""}`}
        >
          {note}
        </span>
      )}
      <Dates row={row} />
    </PictureCard>
  );
}
