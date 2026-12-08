// Order list phone layouts: three ways to calm the phone Orders row, each on the same rows as the
// order-list-progress scene. Today's row stacks six lines: number and kind, status, chain, buyer
// and item, next, ship by.
import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import type { ReactNode } from "react";
import { OrderKind } from "../../../src/pages/orders/NextCell";
import { OrderStatusTag } from "../../../src/pages/orders/OrderStatusTag";
import { currentIndex, isFinished, PROGRESS_ROWS, type ProgressRow } from "../order-list-progress/_fixtures";
import { drawState, IconChain, PhoneOrders, STAGE_ICON, stageWord, Thumb } from "../order-list-progress/_parts";
import "./_layouts.css";

export function PhoneList({ children }: { children: (row: ProgressRow) => ReactNode }) {
  return (
    <PhoneOrders>
      <ul className="m-list co-list oll-list" aria-label="All orders">
        {PROGRESS_ROWS.map((row) => (
          <li key={row.receipt} className="m-row">
            {children(row)}
          </li>
        ))}
      </ul>
    </PhoneOrders>
  );
}

/** Custom or regular as a corner badge on the picture, instead of a tag on its own line. */
function KindThumb({ row }: { row: ProgressRow }) {
  return (
    <span className="oll-thumb">
      <Thumb row={row} />
      <span className={row.custom ? "oll-kind oll-kind--custom" : "oll-kind"} title={row.custom ? "Custom" : "Regular"}>
        {row.custom ? <PaintBrushIcon weight="bold" /> : <TShirtIcon weight="bold" />}
      </span>
    </span>
  );
}

function ShipBy({ row }: { row: ProgressRow }) {
  return row.shipBy ? <span className="oll-ship co-num">Ship by {row.shipBy}</span> : null;
}

/* ------------------------------------------------------------------ A · Tidy stack */

/** A: three aligned lines - who and what, the status, the chain. The order number, variant and
 * Next sentence move to the order page; the kind becomes a badge on the picture. */
export function TidyRow({ row }: { row: ProgressRow }) {
  return (
    <button type="button" className="m-row__main oll-a">
      <KindThumb row={row} />
      <span className="oll-a__text">
        <span className="oll-a__top">
          <span className="oll-a__who">
            <strong>{row.buyer}</strong> · {row.item}
          </span>
          <ShipBy row={row} />
        </span>
        <span className="oll-a__status">
          <OrderStatusTag tone={row.tone} label={row.label} />
          {row.send && <PaperPlaneTiltIcon className="oll-send" aria-label="Message ready" />}
        </span>
        <IconChain row={row} compact />
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ B · Ring */

const RING = { size: 58, r: 26.5, gap: 3.2 };

/** The order's stages as segments of a ring around its picture, the current one in colour. */
function ProgressRing({ row }: { row: ProgressRow }) {
  const c = 2 * Math.PI * RING.r;
  const per = c / row.stages.length;
  return (
    <span className="oll-ring">
      <svg viewBox={`0 0 ${RING.size} ${RING.size}`} aria-hidden="true">
        {row.stages.map((s, i) => (
          <circle
            key={s.name}
            className={`oll-ring__seg oll-ring__seg--${drawState(row, s, i)}`}
            cx={RING.size / 2}
            cy={RING.size / 2}
            r={RING.r}
            strokeDasharray={`${per - RING.gap} ${c}`}
            strokeDashoffset={-i * per}
            transform={`rotate(-90 ${RING.size / 2} ${RING.size / 2})`}
          />
        ))}
      </svg>
      <Thumb row={row} />
    </span>
  );
}

/** B: two lines beside a ringed picture - the status in its colour, then who and what. A buyer's
 * own words still show, since they're the reason to open the order. */
export function RingRow({ row }: { row: ProgressRow }) {
  const at = currentIndex(row.stages);
  const step = isFinished(row) ? "Complete" : `Step ${at + 1} of ${row.stages.length} · ${stageWord(row)}`;
  return (
    <button type="button" className="m-row__main oll-b">
      <ProgressRing row={row} />
      <span className="oll-b__text">
        <span className="oll-b__top">
          <span className={`oll-b__label oll-b__label--${row.tone}`}>{row.label}</span>
          <ShipBy row={row} />
        </span>
        <span className="oll-b__who">
          {row.buyer} · {row.item}
        </span>
        <span className="oll-b__step">
          {row.custom && <PaintBrushIcon weight="bold" aria-label="Custom" />}
          {step}
          {row.tone === "warn" && <span className="oll-b__quote">{row.next}</span>}
        </span>
      </span>
      {row.send && (
        <span className="oll-b__send" aria-label="Send message">
          <PaperPlaneTiltIcon weight="bold" />
        </span>
      )}
    </button>
  );
}

/* ------------------------------------------------------------------ C · Cards */

/** C: each order a card - the chain is the card's header with the stage named, the body says who
 * and what's next, and a message due now is a real button in the footer. */
export function CardRow({ row }: { row: ProgressRow }) {
  const at = currentIndex(row.stages);
  const stage = row.stages[at]!;
  return (
    <div className={`oll-c oll-c--${drawState(row, stage, at)}`}>
      <span className="oll-c__head">
        <IconChain row={row} compact label={false} />
        <span className="oll-c__stage">
          {isFinished(row) ? "Complete" : <>{STAGE_ICON[stage.name]} {stage.name}</>}
        </span>
      </span>
      <button type="button" className="oll-c__body">
        <KindThumb row={row} />
        <span className="oll-c__text">
          <span className="oll-c__top">
            <strong>{row.buyer}</strong>
            <ShipBy row={row} />
          </span>
          <span className="oll-c__item">{row.item}</span>
          <span className={row.tone === "warn" ? "oll-c__next oll-c__next--quote" : "oll-c__next"}>{row.next}</span>
        </span>
      </button>
      <span className="oll-c__foot">
        <OrderStatusTag tone={row.tone} label={row.label} />
        {row.send && (
          <span className="btn btn-primary oll-c__send">
            <PaperPlaneTiltIcon weight="bold" /> Send
          </span>
        )}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ Today */

/** The phone row as the app builds it now. */
export function TodayRow({ row }: { row: ProgressRow }) {
  return (
    <button type="button" className="m-row__main">
      <Thumb row={row} />
      <span className="co-list__text">
        <span className="co-list__id co-num">
          #{row.receipt} <OrderKind custom={row.custom} />
        </span>
        <OrderStatusTag tone={row.tone} label={row.label} />
        <IconChain row={row} compact label={false} />
        <span className="co-list__sub">{`${row.buyer} · ${row.item} · ${row.variant}`}</span>
        <span className="co-list__next">
          {row.send && <PaperPlaneTiltIcon aria-hidden="true" />} {row.next}
        </span>
      </span>
      {row.shipBy && (
        <span className="co-list__ship co-num">
          <span className="co-muted">Ship by</span>
          <strong>{row.shipBy}</strong>
        </span>
      )}
    </button>
  );
}
