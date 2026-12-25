// What every direction's card is made of: the picture, the stage chain, the names and the dates.
// Pictures, states and words are the app's own; only their size and place change here.
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { ChatCircleDotsIcon } from "@phosphor-icons/react/dist/csr/ChatCircleDots";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { PenNibIcon } from "@phosphor-icons/react/dist/csr/PenNib";
import { PrinterIcon } from "@phosphor-icons/react/dist/csr/Printer";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { ThumbsUpIcon } from "@phosphor-icons/react/dist/csr/ThumbsUp";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useState, type ReactNode } from "react";
import type { OrderRow, Stage } from "../../../src/api/orders";
import { BrandIcon } from "../../../src/pages/orders/BrandIcon";
import { orderActions } from "../../../src/pages/orders/orderSwipe";
import { daysAfter, monthDay, nextLine, relativeDay } from "../../../src/pages/orders/orderText";
import { currentStage } from "../../../src/pages/orders/stages";
import { SwipeReveal } from "../../../src/phone/SwipeReveal";
import { ORDERS, PICTURE } from "./_fixtures";
import { PhoneShell } from "./_shell";
import "./_refine.css";

const ICON: Record<string, ReactNode> = {
  Ordered: <ReceiptIcon weight="bold" />,
  Photo: <CameraIcon weight="bold" />,
  Proof: <PenNibIcon weight="bold" />,
  "Buyer approval": <ThumbsUpIcon weight="bold" />,
  Printing: <PrinterIcon weight="bold" />,
  Shipped: <TruckIcon weight="bold" />,
  Delivered: <PackageIcon weight="bold" />,
  "Check-in": <ChatCircleDotsIcon weight="bold" />,
  Review: <StarIcon weight="bold" />,
};

/** The card's mood: whose move it is, and whether something is wrong. */
export type Mood = "yours" | "warn" | "waiting" | "done";
export function moodOf(row: OrderRow): Mood {
  if (row.tone === "warn" || row.tone === "error") return "warn";
  if (row.group === "needs_you") return "yours";
  return row.group;
}

export function Picture({ row }: { row: OrderRow }) {
  return (
    <span className="olr-pic">
      <img src={PICTURE[row.receipt]} alt="" draggable={false} />
      <span className={row.custom ? "olr-kind olr-kind--custom" : "olr-kind"} title={row.custom ? "Custom" : "Regular"}>
        {row.custom ? <PaintBrushIcon weight="bold" /> : <TShirtIcon weight="bold" />}
      </span>
    </span>
  );
}

/** The app's stage chain, stretched over the width it is given. */
export function Chain({ row }: { row: OrderRow }) {
  const at = currentStage(row.stages);
  const drawn = (stage: Stage, i: number) =>
    i === at && stage.state === "now" && row.group === "waiting" ? "wait" : stage.state;
  return (
    <span className="olr-chain" aria-hidden="true">
      {row.stages.map((stage, i) => (
        <span key={stage.name} className="olr-chain__step">
          {i > 0 && <span className={row.stages[i - 1]!.state === "done" ? "olr-link olr-link--done" : "olr-link"} />}
          <span className={`olr-node olr-node--${drawn(stage, i)}`}>
            {ICON[stage.name]}
            {stage.state === "warn" && <span className="olr-node__bang">!</span>}
          </span>
        </span>
      ))}
    </span>
  );
}

/** Who bought it on Etsy and who Printify ships to: once, by both favicons, when they're one person. */
export function Names({ row }: { row: OrderRow }) {
  const { buyer, recipient } = row.people;
  if (buyer === recipient)
    return (
      <span className="olr-names" aria-label={`Etsy buyer and recipient ${buyer}`}>
        <span className="olr-name">
          <span className="olr-both">
            <BrandIcon brand="etsy" />
            <BrandIcon brand="printify" />
          </span>
          {buyer}
        </span>
      </span>
    );
  return (
    <span className="olr-names">
      <span className="olr-name" aria-label={`Etsy buyer ${buyer}`}>
        <BrandIcon brand="etsy" /> {buyer}
      </span>
      <span className="olr-name" aria-label={`Recipient ${recipient}`}>
        <BrandIcon brand="printify" /> {recipient}
      </span>
    </span>
  );
}

export function Item({ row }: { row: OrderRow }) {
  return (
    <span className="olr-item">
      <span>{row.listing}</span>
      <span className="olr-item__variant">{row.variant}</span>
    </span>
  );
}

/** `carried`: the dates line says the carrier, so the sentence that only names it goes. */
export function Next({ row, carried = false }: { row: OrderRow; carried?: boolean }) {
  const next = nextLine(row);
  if (!next || next === row.label || (carried && carrierOf(row))) return null;
  return <span className={next.startsWith("“") ? "olr-next olr-next--quote" : "olr-next"}>{next.replace(/\.$/, "")}</span>;
}

const days = (n: number) => (n === 1 ? "1 day" : `${n} days`);

/** A shipped order's Next sentence is its date and carrier, which the dates line already holds. */
const carrierOf = (row: OrderRow) => (row.shipped_at && /^With /.test(nextLine(row)) ? nextLine(row).slice(5) : null);

/** How Printify's date, or the day it shipped, compares with Etsy's. */
function marginOf(row: OrderRow): { words: string; late: boolean } | null {
  const when = row.shipped_at ?? row.printify_ships_at;
  if (!when || !row.ship_by) return null;
  const late = daysAfter(when, row.ship_by);
  if (late > 0) return { words: `${days(late)} late`, late: true };
  if (late < 0) return { words: `${days(-late)} early`, late: false };
  return { words: "On time", late: false };
}

export function Margin({ row }: { row: OrderRow }) {
  const margin = marginOf(row);
  if (!margin) return null;
  return (
    <span className={margin.late ? "olr-margin olr-margin--late" : "olr-margin"}>
      {margin.late ? <WarningIcon weight="fill" /> : <CheckCircleIcon weight="fill" />}
      {margin.words}
    </span>
  );
}

/** Each date by the site it comes from, then how they compare unless the card says so elsewhere. */
export function Dates({ row, margin = true }: { row: OrderRow; margin?: boolean }) {
  const now = Date.now();
  const late = marginOf(row)?.late ?? false;
  return (
    <span className="olr-dates">
      {row.shipped_at ? (
        <span className="olr-date">
          <TruckIcon weight="bold" />
          <span>Shipped</span>
          <b>{monthDay(row.shipped_at)}</b>
          {!margin && carrierOf(row) && <span>with {carrierOf(row)}</span>}
        </span>
      ) : (
        <>
          <span className="olr-date">
            <BrandIcon brand="etsy" />
            <span>Etsy</span>
            <b>{relativeDay(row.ship_by!, now)}</b>
          </span>
          {row.printify_ships_at && (
            <span className={late ? "olr-date olr-date--late" : "olr-date"}>
              <BrandIcon brand="printify" />
              <span>Printify</span>
              <b>{relativeDay(row.printify_ships_at, now)}</b>
            </span>
          )}
        </>
      )}
      {margin && <Margin row={row} />}
    </span>
  );
}

/** The status in a line: the server's Next sentence, or why the ship-by date is at risk. */
export function Says({ row }: { row: OrderRow }) {
  if (!row.next && row.ship_by_risk) return <span className="olr-next">{row.ship_by_risk}</span>;
  return <Next row={row} carried />;
}

type End = { key: string; brand: ReactNode; what: string; when: string; at: string };

/** The two dates in the order they fall, with the gap between them written on the line that joins
 * them: Printify's day and Etsy's, or the day it shipped and the day it was due. */
export function DateLine({ row }: { row: OrderRow }) {
  const now = Date.now();
  const margin = marginOf(row);
  const due: End | null = row.ship_by && {
    key: "etsy",
    brand: <BrandIcon brand="etsy" />,
    what: row.shipped_at ? "Due" : "Etsy",
    when: row.shipped_at ? monthDay(row.ship_by) : relativeDay(row.ship_by, now),
    at: row.ship_by,
  } || null;
  const ships: End | null = row.shipped_at
    ? { key: "gone", brand: <TruckIcon weight="bold" />, what: carrierOf(row) ?? "Shipped", when: monthDay(row.shipped_at), at: row.shipped_at }
    : row.printify_ships_at
      ? { key: "printify", brand: <BrandIcon brand="printify" />, what: "Printify", when: relativeDay(row.printify_ships_at, now), at: row.printify_ships_at }
      : null;
  const ends = [ships, due].filter((end): end is End => end !== null).sort((a, b) => daysAfter(a.at, b.at));
  const end = ({ key, brand, what, when }: End) => (
    <span key={key} className={`olr-end olr-end--${key}`}>
      {brand}
      <span>{what}</span>
      <b>{when}</b>
    </span>
  );
  return (
    <span className={margin?.late ? "olr-span olr-span--late" : "olr-span"}>
      {ends[0] && end(ends[0])}
      {margin && <span className="olr-gap">{margin.words}</span>}
      {ends[1] && end(ends[1])}
    </span>
  );
}

/** Like `Says`, but a date at risk names the step the order page offers for it. */
export function Does({ row }: { row: OrderRow }) {
  if (!row.next && row.ship_by_risk) return <span className="olr-next">Extend the ship-by date on Etsy</span>;
  return <Next row={row} />;
}

/** Whether a sentence only says the status again: "Happy", then "Noor is happy". */
const restates = (label: string, next: string) => {
  const said = next.toLowerCase();
  return label.toLowerCase().split(" ").filter((word) => word.length > 2).every((word) => said.includes(word));
};

/** Like `Does`, but only when it adds something to the status above it. */
export function Adds({ row }: { row: OrderRow }) {
  return restates(row.label, nextLine(row)) ? null : <Does row={row} />;
}

/** The status in one line, with a date at risk said as a forecast: how far to move it. */
export function Step({ row }: { row: OrderRow }) {
  const margin = marginOf(row);
  if (!row.next && margin?.late) return <span className="olr-next">Extend it by {margin.words.replace(" late", "")} on Etsy</span>;
  return <Adds row={row} />;
}

/** One name when the buyer is also the recipient; both, by the site each comes from, when not. */
export function People({ row }: { row: OrderRow }) {
  const { buyer, recipient } = row.people;
  if (buyer === recipient)
    return (
      <span className="olr-names" aria-label={`Etsy buyer and recipient ${buyer}`}>
        <span className="olr-name">{buyer}</span>
      </span>
    );
  return <Names row={row} />;
}

const lower = (day: string) => (/^(In|Today|Tomorrow|Yesterday)/.test(day) ? day.toLowerCase() : day);

/** When it ships on the left, when Etsy expects it on the right, always, and the gap between. */
export function ShipLine({ row }: { row: OrderRow }) {
  const now = Date.now();
  const margin = marginOf(row);
  return (
    <span className={margin?.late ? "olr-span olr-span--late" : "olr-span"}>
      {row.shipped_at ? (
        <span className="olr-end olr-end--gone">
          <TruckIcon weight="bold" />
          <span>Shipped</span>
          <b>{monthDay(row.shipped_at)}</b>
        </span>
      ) : (
        row.printify_ships_at && (
          <span className="olr-end olr-end--printify">
            <BrandIcon brand="printify" />
            <span>Ships</span>
            <b>{lower(relativeDay(row.printify_ships_at, now))}</b>
          </span>
        )
      )}
      {margin && (
        <span className="olr-gap">
          <i>
            {margin.late && <WarningIcon weight="fill" />}
            {margin.words}
          </i>
        </span>
      )}
      {row.ship_by && (
        <span className="olr-end olr-end--etsy">
          <BrandIcon brand="etsy" />
          <span>Due</span>
          <b>{row.shipped_at ? monthDay(row.ship_by) : lower(relativeDay(row.ship_by, now))}</b>
        </span>
      )}
    </span>
  );
}

/** The two dates and the gap, quiet unless late. The mark is the site each date comes from. */
export function DueLine({ row }: { row: OrderRow }) {
  const now = Date.now();
  const margin = marginOf(row);
  const ships = row.shipped_at ?? row.printify_ships_at;
  const said = (iso: string) => (row.shipped_at ? monthDay(iso) : lower(relativeDay(iso, now)));
  return (
    <span className={`olr-due${margin?.late ? " olr-due--late" : ""}${row.shipped_at ? " olr-due--gone" : ""}`}>
      {ships && (
        <span className="olr-due__end">
          <BrandIcon brand="printify" /> {row.shipped_at ? "Shipped" : "Ships"} <b>{said(ships)}</b>
        </span>
      )}
      {margin && (
        <span className="olr-due__gap">
          {margin.late && <WarningIcon weight="fill" />}
          {margin.words}
        </span>
      )}
      {row.ship_by && (
        <span className="olr-due__end olr-due__end--etsy">
          <BrandIcon brand="etsy" /> Due <b>{said(row.ship_by)}</b>
        </span>
      )}
    </span>
  );
}

/** The dates as two phrases: when it ships and how that compares, then when it's due. */
export function TwoDates({ row }: { row: OrderRow }) {
  const now = Date.now();
  const margin = marginOf(row);
  const ships = row.shipped_at ?? row.printify_ships_at;
  const said = (iso: string) => (row.shipped_at ? monthDay(iso) : lower(relativeDay(iso, now)));
  const soon = !row.shipped_at && row.ship_by && daysAfter(row.ship_by, new Date(now).toISOString()) <= 3;
  return (
    <span className={`olr-two${margin?.late ? " olr-two--late" : ""}${row.shipped_at ? " olr-two--gone" : ""}`}>
      {ships && (
        <span className="olr-two__end">
          <BrandIcon brand="printify" /> {row.shipped_at ? "Shipped" : "Ships"} <b>{said(ships)}</b>
          {margin && <i>{margin.words}</i>}
        </span>
      )}
      {row.ship_by && (
        <span className={soon ? "olr-two__end olr-two__end--soon" : "olr-two__end"}>
          <BrandIcon brand="etsy" /> Due <b>{said(row.ship_by)}</b>
        </span>
      )}
    </span>
  );
}

/** Two of the app's statuses said another way: the step rather than the problem, and whose mood it is. */
const TITLES: Record<string, string> = { "Ship-by date at risk": "Extend ship-by date", Happy: "Buyer happy" };

export function Title({ row }: { row: OrderRow }) {
  return <strong className="olr-status">{TITLES[row.label] ?? row.label}</strong>;
}

/** What to do in full ink; what has only happened, quieter. */
export function Line({ row }: { row: OrderRow }) {
  const margin = marginOf(row);
  if (!row.next && margin?.late)
    return <span className="olr-next">Printify ships {margin.words.replace(" late", "")} after it's due</span>;
  const fact = row.group !== "needs_you" || /^(With|Delivered) /.test(nextLine(row));
  return (
    <span className={fact ? "olr-line olr-line--fact" : "olr-line"}>
      <Adds row={row} />
    </span>
  );
}

/** Both dates together, in the order the names come, and how they compare down the right edge. */
export function Verdict({ row }: { row: OrderRow }) {
  const now = Date.now();
  const margin = marginOf(row);
  const ships = row.shipped_at ?? row.printify_ships_at;
  const said = (iso: string) => (row.shipped_at ? monthDay(iso) : lower(relativeDay(iso, now)));
  const state = row.shipped_at ? "gone" : margin?.late ? "late" : "live";
  return (
    <span className={`olr-verdict olr-verdict--${state}`}>
      {row.ship_by && (
        <span className="olr-verdict__due">
          <BrandIcon brand="etsy" /> Due <b>{said(row.ship_by)}</b>
        </span>
      )}
      {ships && (
        <span className="olr-verdict__ships">
          <BrandIcon brand="printify" /> {row.shipped_at ? "Shipped" : "Ships"} <b>{said(ships)}</b>
        </span>
      )}
      {margin && <i>{margin.words}</i>}
    </span>
  );
}

/** The step, and across from it how the order stands against its due date. */
export function TitleRow({ row }: { row: OrderRow }) {
  const margin = marginOf(row);
  const state = row.shipped_at ? "gone" : margin?.late ? "late" : "live";
  return (
    <span className="olr-titlerow">
      <Title row={row} />
      {margin && <i className={`olr-stands olr-stands--${state}`}>{margin.words}</i>}
    </span>
  );
}

/** Both dates on the text's last line. */
export function DatePair({ row, carrier = false }: { row: OrderRow; carrier?: boolean }) {
  const now = Date.now();
  const ships = row.shipped_at ?? row.printify_ships_at;
  const said = (iso: string) => (row.shipped_at ? monthDay(iso) : lower(relativeDay(iso, now)));
  return (
    <span className={row.shipped_at ? "olr-datepair olr-datepair--gone" : "olr-datepair"}>
      {row.ship_by && (
        <span>
          <BrandIcon brand="etsy" /> Due <b>{said(row.ship_by)}</b>
        </span>
      )}
      {ships && (
        <span>
          <BrandIcon brand="printify" /> {row.shipped_at ? "Shipped" : "Ships"} {said(ships)}
          {carrier && carrierOf(row) && `, ${carrierOf(row)}`}
        </span>
      )}
    </span>
  );
}

/** What the title doesn't already say: how far to move a date at risk, the buyer's words, what has happened. */
export function Context({ row }: { row: OrderRow }) {
  const margin = marginOf(row);
  const next = nextLine(row).replace(/\.$/, "");
  if (!row.next && margin?.late)
    return <span className="olr-context">Will ship late: move it {margin.words.replace(" late", "")} on Etsy</span>;
  // "Approve in Printify", then "Approve this order to start production": the same step twice.
  // The carrier goes with the day it shipped, on the dates line.
  if (!next || carrierOf(row) || restates(row.label, next) || next.split(" ")[0] === row.label.split(" ")[0]) return null;
  if (next.startsWith("“")) return <span className="olr-context olr-context--quote">{next}</span>;
  return <span className="olr-context">{next}</span>;
}

const idle = { run: () => {}, open: () => {}, review: () => {}, notify: () => {} };

/** The round 1 page head: title over sync age, then tabs, then the groups. */
function TabbedHead() {
  return (
    <>
      <header className="olr-head">
        <div>
          <h1>Orders</h1>
          <span>Synced 14 minutes ago</span>
        </div>
        <button type="button" className="olr-round" aria-label="Search and filter orders">
          <MagnifyingGlassIcon weight="bold" />
        </button>
        <button type="button" className="olr-round" aria-label="Sync orders">
          <ArrowsClockwiseIcon weight="bold" />
        </button>
      </header>
      <div className="olr-views" role="tablist" aria-label="Orders">
        <button type="button" className="olr-view" role="tab" aria-selected="true">Orders</button>
        <button type="button" className="olr-view" role="tab" aria-selected="false">Follow-up messages</button>
      </div>
    </>
  );
}

/** One line: the two views are the title, and the sync button carries its own age. */
function TitleHead() {
  return (
    <header className="olr-bar">
      <div className="olr-titles" role="tablist" aria-label="Orders">
        <h1><button type="button" className="olr-title" role="tab" aria-selected="true">Orders</button></h1>
        <button type="button" className="olr-title" role="tab" aria-selected="false" aria-label="Follow-up messages">Follow-ups</button>
      </div>
      <button type="button" className="olr-round" aria-label="Search and filter orders">
        <MagnifyingGlassIcon weight="bold" />
      </button>
      <button type="button" className="olr-round olr-round--said" aria-label="Sync orders, last synced 14 minutes ago">
        <ArrowsClockwiseIcon weight="bold" /> 14m
      </button>
    </header>
  );
}

/** The two views as one pair of titles, underlined like the app's tabs. */
function PairHead() {
  return (
    <header className="olr-bar">
      <div className="olr-pair" role="tablist" aria-label="Orders">
        <h1><button type="button" className="olr-title" role="tab" aria-selected="true">Orders</button></h1>
        <button type="button" className="olr-title" role="tab" aria-selected="false" aria-label="Follow-up messages">Follow-ups</button>
      </div>
      <button type="button" className="olr-round" aria-label="Search and filter orders">
        <MagnifyingGlassIcon weight="bold" />
      </button>
      <button type="button" className="olr-round olr-round--said" aria-label="Sync orders, last synced 14 minutes ago">
        <ArrowsClockwiseIcon weight="bold" /> 14m
      </button>
    </header>
  );
}

/** The title and its quieter neighbour; the sync button says when it last ran. */
function QuietHead() {
  return (
    <header className="olr-bar">
      <div className="olr-pair olr-pair--quiet" role="tablist" aria-label="Orders">
        <h1><button type="button" className="olr-title" role="tab" aria-selected="true">Orders</button></h1>
        <button type="button" className="olr-title" role="tab" aria-selected="false" aria-label="Follow-up messages">Follow-ups</button>
      </div>
      <button type="button" className="olr-round" aria-label="Search and filter orders">
        <MagnifyingGlassIcon weight="bold" />
      </button>
      <button type="button" className="olr-round olr-round--said" aria-label="Sync orders, last synced 14 minutes ago">
        <ArrowsClockwiseIcon weight="bold" /> 14m<span className="olr-ago">ago</span>
      </button>
    </header>
  );
}

/** The two views, and one capsule for the two tools. */
function CapsuleHead() {
  return (
    <header className="olr-bar">
      <div className="olr-pair olr-pair--quiet" role="tablist" aria-label="Orders">
        <h1><button type="button" className="olr-title" role="tab" aria-selected="true">Orders</button></h1>
        <button type="button" className="olr-title" role="tab" aria-selected="false" aria-label="Follow-up messages">Follow-ups</button>
      </div>
      <div className="olr-tools">
        <button type="button" className="olr-tool" aria-label="Search and filter orders">
          <MagnifyingGlassIcon weight="bold" />
        </button>
        <button type="button" className="olr-tool" aria-label="Sync orders, last synced 14 minutes ago">
          <ArrowsClockwiseIcon weight="bold" /> <span>14m<span className="olr-ago"> ago</span></span>
        </button>
      </div>
    </header>
  );
}

/** Two equal views, and two round tools; sync carries its age like a tab bar button carries its name. */
function EvenHead() {
  return (
    <header className="olr-bar">
      <div className="olr-pair" role="tablist" aria-label="Orders">
        <h1><button type="button" className="olr-title" role="tab" aria-selected="true">Orders</button></h1>
        <button type="button" className="olr-title" role="tab" aria-selected="false" aria-label="Follow-up messages">Follow-ups</button>
      </div>
      <button type="button" className="olr-round" aria-label="Search and filter orders">
        <MagnifyingGlassIcon weight="bold" />
      </button>
      <button type="button" className="olr-round olr-round--aged" aria-label="Sync orders, last synced 14 minutes ago">
        <ArrowsClockwiseIcon weight="bold" /> <span>14m</span>
      </button>
    </header>
  );
}

/** As `EvenHead`, with the sync age said in full. */
function AgedHead() {
  return (
    <header className="olr-bar">
      <div className="olr-pair" role="tablist" aria-label="Orders">
        <h1><button type="button" className="olr-title" role="tab" aria-selected="true">Orders</button></h1>
        <button type="button" className="olr-title" role="tab" aria-selected="false" aria-label="Follow-up messages">Follow-ups</button>
      </div>
      <button type="button" className="olr-round" aria-label="Search and filter orders">
        <MagnifyingGlassIcon weight="bold" />
      </button>
      <button type="button" className="olr-round olr-round--aged" aria-label="Sync orders, last synced 14 minutes ago">
        <ArrowsClockwiseIcon weight="bold" /> <span>14m ago</span>
      </button>
    </header>
  );
}

const HEADS = { tabs: TabbedHead, title: TitleHead, pair: PairHead, quiet: QuietHead, capsule: CapsuleHead, even: EvenHead, aged: AgedHead };

/** Late orders first, then as the server sends them. */
export const GROUPS = [["needs_you", "Needs you"], ["waiting", "Waiting"], ["done", "Done"], ["all", "All"]] as const;

const byRisk = (a: OrderRow, b: OrderRow) => Number(b.ship_by_risk !== null) - Number(a.ship_by_risk !== null);

/** Late orders, then ones that need a look, then as the server sends them. */
const RANK: Record<Mood, number> = { warn: 1, yours: 2, waiting: 3, done: 4 };
export const byUrgency = (a: OrderRow, b: OrderRow) => byRisk(a, b) || RANK[moodOf(a)] - RANK[moodOf(b)];

/** The page around a direction's cards: its head, the groups with their counts, the swipeable list. */
export function RefinedPage({ look, card, head = "tabs" }: { look: string; card: (row: OrderRow) => ReactNode; head?: keyof typeof HEADS }) {
  const Head = HEADS[head];
  const [group, setGroup] = useState<string>("needs_you");
  const count = (key: string) => ORDERS.filter((row) => key === "all" || row.group === key).length;
  const shown = ORDERS.filter((row) => group === "all" || row.group === group);
  const rows = head === "tabs" ? shown : shown.sort(head === "even" || head === "aged" ? byUrgency : byRisk);
  return (
    <PhoneShell>
      <div className={`olr olr--${look}`}>
        <Head />
        <div className="olr-groups" role="radiogroup" aria-label="Status">
          {GROUPS.map(([key, title]) => (
            <button key={key} type="button" className="olr-group" role="radio" aria-checked={group === key} onClick={() => setGroup(key)}>
              {title} <b>{count(key)}</b>
            </button>
          ))}
        </div>
        <ul className="olr-list" aria-label="Orders">
          {rows.map((row, i) => (
            <li key={row.receipt}>
              {["capsule", "even", "aged"].includes(head) && group === "all" && row.group !== rows[i - 1]?.group && (
                <h2 className="olr-section">{GROUPS.find(([key]) => key === row.group)![1]}</h2>
              )}
              <SwipeReveal actions={orderActions(row, idle)}>
                <article className={`olr-card olr-card--${moodOf(row)}${row.ship_by_risk ? " olr-card--late" : ""}`} tabIndex={0} aria-label={`${row.people.buyer}: ${row.label}`}>
                  {card(row)}
                </article>
              </SwipeReveal>
            </li>
          ))}
        </ul>
      </div>
    </PhoneShell>
  );
}
