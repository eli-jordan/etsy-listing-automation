// Shared pieces of the order-list progress mockup: the Orders page around the rows (desktop
// and phone), the stage icons, and the four progress treatments A-D.
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { ChatCircleDotsIcon } from "@phosphor-icons/react/dist/csr/ChatCircleDots";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { MinusIcon } from "@phosphor-icons/react/dist/csr/Minus";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { PenNibIcon } from "@phosphor-icons/react/dist/csr/PenNib";
import { PrinterIcon } from "@phosphor-icons/react/dist/csr/Printer";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { ThumbsUpIcon } from "@phosphor-icons/react/dist/csr/ThumbsUp";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import type { ReactNode } from "react";
import { StatusChips } from "../../../src/pages/phoneLists/StatusChips";
import { Shell, Thumb } from "../orders-follow-ups/_parts";
import { currentIndex, isWaiting, PROGRESS_ROWS, type ProgressRow, type Stage } from "./_fixtures";
import "./_olp.css";

export const STAGE_ICON: Record<string, ReactNode> = {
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

/** The state a stage draws in: the current stage reads "wait" when the move is someone else's. */
function drawState(row: ProgressRow, stage: Stage, index: number): string {
  if (index === currentIndex(row.stages) && stage.state === "now" && isWaiting(row)) return "wait";
  return stage.state;
}

function stageWord(row: ProgressRow): string {
  const at = currentIndex(row.stages);
  const finished = row.stages.every((s) => s.state === "done" || s.state === "skipped");
  return finished ? "Complete" : row.stages[at]!.name;
}

/* ------------------------------------------------------------------ A · Dot track */

/** A: a row of small dots under the status tag, the current one ringed and named. */
export function DotTrack({ row }: { row: ProgressRow }) {
  const at = currentIndex(row.stages);
  return (
    <span className="olp-dots" aria-label={`Stage ${at + 1} of ${row.stages.length}: ${stageWord(row)}`}>
      <span className="olp-dots__row" aria-hidden="true">
        {row.stages.map((s, i) => (
          <span key={s.name} className={`olp-dot olp-dot--${drawState(row, s, i)}`} title={s.name} />
        ))}
      </span>
      <span className="olp-dots__name">{stageWord(row)}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ B · Icon chain */

function ChainBadge({ state }: { state: string }) {
  if (state === "done") return <span className="olp-chain__badge olp-chain__badge--done"><CheckIcon weight="bold" /></span>;
  if (state === "skipped") return <span className="olp-chain__badge olp-chain__badge--skipped"><MinusIcon weight="bold" /></span>;
  if (state === "warn") return <span className="olp-chain__badge olp-chain__badge--warn">!</span>;
  return null;
}

/** B: AI Mode's node chain - one icon per stage, dashed links that go solid behind the order,
 * the current node breathing. */
export function IconChain({ row, compact = false }: { row: ProgressRow; compact?: boolean }) {
  return (
    <span className={compact ? "olp-chain olp-chain--compact" : "olp-chain"}>
      <ol className="olp-chain__nodes" aria-label="Order progress">
        {row.stages.map((s, i) => {
          const state = drawState(row, s, i);
          const prev = row.stages[i - 1];
          return (
            <li key={s.name} className="olp-chain__step">
              {prev && (
                <span
                  className={prev.state === "done" ? "olp-chain__link olp-chain__link--done" : "olp-chain__link"}
                  aria-hidden="true"
                />
              )}
              <span className={`olp-chain__node olp-chain__node--${state}`} title={s.name} aria-label={`${s.name}: ${s.state}`}>
                {STAGE_ICON[s.name]}
                <ChainBadge state={s.state} />
              </span>
            </li>
          );
        })}
      </ol>
      <span className="olp-chain__label">{stageWord(row)}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ C · Edge bar */

/** C: the row's own bottom edge is the progress bar - one segment per stage. */
export function EdgeBar({ row }: { row: ProgressRow }) {
  return (
    <span className="olp-edge" aria-hidden="true">
      {row.stages.map((s, i) => (
        <span key={s.name} className={`olp-edge__seg olp-edge__seg--${drawState(row, s, i)}`} />
      ))}
    </span>
  );
}

export function StepCount({ row }: { row: ProgressRow }) {
  const at = currentIndex(row.stages);
  const finished = row.stages.every((s) => s.state === "done" || s.state === "skipped");
  return (
    <span className="olp-count co-num">
      {finished ? (
        <strong>Complete</strong>
      ) : (
        <>
          <span className="co-muted">{`${at + 1}/${row.stages.length}`}</span> <strong>{row.stages[at]!.name}</strong>
        </>
      )}
    </span>
  );
}

/* ------------------------------------------------------------------ D · Stage lanes */

/** D's shared lanes: custom orders use all eight; a regular order starts at Printing, where
 * Printify makes it, so "Ordered" sits in that lane. */
export const LANES = ["Photo", "Proof", "Buyer approval", "Printing", "Shipped", "Delivered", "Check-in", "Review"] as const;
export const LANE_SHORT: Record<string, string> = { "Buyer approval": "Approval" };

export function laneStates(row: ProgressRow): (Stage | null)[] {
  if (row.custom) return row.stages;
  const [ordered, ...rest] = row.stages;
  return [null, null, null, { ...ordered!, name: "Printing" }, ...rest];
}

export function currentLane(row: ProgressRow): number {
  return currentIndex(row.stages) + (row.custom ? 0 : 3);
}

/* ------------------------------------------------------------------ Page chrome */

const GROUPS = [
  { key: "needs_you", title: "Needs you", hint: "" },
  { key: "waiting", title: "Waiting", hint: "On the buyer, Printify or the parcel" },
  { key: "done", title: "Done", hint: "" },
] as const;

/** The desktop Orders page head, tabs and toolbar, then one section per group. */
export function DesktopOrders({ table }: { table: (rows: ProgressRow[]) => ReactNode }) {
  return (
    <Shell>
      <div className="page-head">
        <h1 className="page-head__title">Orders</h1>
        <span className="page-head__meta">Synced with Etsy 12 minutes ago</span>
        <div className="page-head__actions">
          <button type="button" className="btn btn-secondary">
            <ArrowsClockwiseIcon aria-hidden="true" />
            Sync orders
          </button>
        </div>
      </div>
      <div className="line-tabs" role="tablist" aria-label="Orders">
        <button type="button" role="tab" aria-selected className="line-tab">
          Orders <span className="co-nav-count fu-tab-count">6</span>
        </button>
        <button type="button" role="tab" aria-selected={false} className="line-tab">
          Follow-up messages
        </button>
      </div>
      <div className="toolbar">
        <input className="input toolbar__search" type="text" placeholder="Search by order, buyer, item or pet…" aria-label="Search orders" />
        <label className="toolbar__filter">
          <span className="toolbar__filter-label">Show</span>
          <select className="input ofu-toolbar-filter" defaultValue="all">
            <option value="all">All orders</option>
          </select>
        </label>
      </div>
      {GROUPS.map(({ key, title, hint }) => {
        const rows = PROGRESS_ROWS.filter((r) => r.group === key);
        return (
          <section key={key} className="co-group" aria-label={title}>
            <div className="co-group__head">
              <h2 className="co-group__title">{title}</h2>
              <span className="co-muted co-num">{rows.length}</span>
              {hint && <span className="co-muted co-small fu-group__hint">{hint}</span>}
            </div>
            {table(rows)}
          </section>
        );
      })}
    </Shell>
  );
}

const LABELS = { needs_you: "Needs you", waiting: "Waiting", done: "Done" } as const;

/** The phone Orders page with every group shown (the "All" chip), so each treatment is seen on
 * every kind of order. */
export function PhoneOrders({ children, chips = true }: { children: ReactNode; chips?: boolean }) {
  return (
    <Shell phone>
      <div className="page-head">
        <h1 className="page-head__title">Orders</h1>
      </div>
      <div className="toolbar">
        <input className="input toolbar__search" type="text" placeholder="Search orders…" aria-label="Search orders" />
      </div>
      {chips && (
        <div className="co-phone-filters">
          <StatusChips statuses={PROGRESS_ROWS.map((r) => r.group)} labels={LABELS} value="all" onChange={() => {}} />
        </div>
      )}
      {children}
    </Shell>
  );
}

/** The order cell every desktop table opens with. */
export function OrderCell({ row, extra }: { row: ProgressRow; extra?: ReactNode }) {
  return (
    <span className="co-order-cell">
      <Thumb row={row} />
      <span>
        <span className="co-order-cell__id co-num">#{row.receipt}</span>
        {row.custom && <span className="tag tag-neutral ofu-custom">Custom</span>}
        <br />
        <span className="co-muted co-small">
          {row.buyer} · {row.placed}
        </span>
        {extra}
      </span>
    </span>
  );
}

export { Thumb };
