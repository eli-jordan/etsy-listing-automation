import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { SmileySadIcon } from "@phosphor-icons/react/dist/csr/SmileySad";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { useState, type MouseEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { markSent, prepareReviewRequest, readAs, type FollowUpKind } from "../../api/followUps";
import type { NextStep, OrderRow } from "../../api/orders";
import { EXTEND } from "./extension";
import { nextLine } from "./orderText";
import { reviewPath } from "./review";
import { useReceiptAction } from "./useOrderPage";
import { printifyUrl } from "./links";
import { ErrorText } from "../../components/ui/ErrorText";

const KIND =
  "inline-flex items-center gap-[3px] px-[6px] py-0 align-[2px] text-xs [&_svg]:h-[12px] [&_svg]:w-[12px]";
const MINI_BODY = "overflow-hidden whitespace-normal text-ink-muted line-clamp-2 [line-clamp:2]";

/** Which kind of order a row is, at a glance: a design made per order, or a stock design. */
export function OrderKind({ custom }: { custom: boolean }) {
  return custom ? (
    <span className={`tag tag-accent-2 ${KIND}`} title="Designed per order from the buyer's photo">
      <PaintBrushIcon aria-hidden="true" />
      Custom
    </span>
  ) : (
    <span className={`tag tag-neutral ${KIND}`} title="A stock design, followed up after it ships">
      <TShirtIcon aria-hidden="true" />
      Regular
    </span>
  );
}

/** The row's own click opens the order; a button in the cell does only what it says. */
function stopping(handler: () => void) {
  return (event: MouseEvent) => {
    event.stopPropagation();
    handler();
  };
}

function Mini({
  title,
  body,
  quote = false,
  error,
  children,
}: {
  title: string;
  body: string | null;
  quote?: boolean;
  error?: string;
  children?: ReactNode;
}) {
  return (
    <span className="grid min-w-0 gap-[4px]">
      {title && <span className="font-semibold text-text">{title}</span>}
      {body && (
        <span
          className={
            quote ? `${MINI_BODY} pl-2 [border-left:2px_solid_var(--color-divider)]` : MINI_BODY
          }
        >
          {body}
        </span>
      )}
      {children && (
        <span className="mt-[2px] flex flex-wrap items-center gap-[6px] [&_.btn]:gap-[5px]">
          {children}
        </span>
      )}
      {error && <ErrorText inline>{error}</ErrorText>}
    </span>
  );
}

/** Where a message the seller approved has got to, in place of its send button. */
const OUTBOX: Record<NonNullable<OrderRow["outbox"]>, string> = {
  approved: "Approved, sending soon",
  sending: "Sending…",
  retrying: "Not sent yet, trying again",
  failed: "Not sent: open the order",
  sent: "Sent, checking Etsy",
};

function OutboxNote({ going }: { going: NonNullable<OrderRow["outbox"]> }) {
  return (
    <span className={going === "failed" ? "text-sm text-danger" : "text-sm text-ink-muted"}>
      {OUTBOX[going]}
    </span>
  );
}

/** Why an order whose own next step sends nothing is under Needs you: a message failed. */
function Unsent({ row }: { row: OrderRow }) {
  return row.outbox === "failed" ? <OutboxNote going="failed" /> : null;
}

/** A message to send opens the order at it, at the end of its timeline, where the seller
 * reads the conversation before pressing Send; one on its way says how it's going. */
function ReviewLink({ row, look }: { row: OrderRow; look: string }) {
  if (row.outbox) return <OutboxNote going={row.outbox} />;
  return (
    <Link
      className={look}
      to={reviewPath(row.receipt)}
      onClick={(event) => event.stopPropagation()}
    >
      <PaperPlaneTiltIcon aria-hidden="true" />
      Review & send
    </Link>
  );
}

function DueMini({ row, kind, step }: { row: OrderRow; kind: FollowUpKind; step: NextStep }) {
  const { busy, refusal: error, run } = useReceiptAction(row.receipt);
  return (
    <Mini title={step.title} body={step.body} error={error}>
      <ReviewLink row={row} look="btn btn-primary btn-sm" />
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={busy}
        title="You sent it another way"
        onClick={stopping(() => void run(() => markSent(row.receipt, kind)))}
      >
        Mark as sent
      </button>
    </Mini>
  );
}

function ShipByMini({ row }: { row: OrderRow }) {
  return (
    <Mini title={row.next} body={null}>
      {row.outbox ? (
        <OutboxNote going={row.outbox} />
      ) : (
        <Link
          className="btn btn-primary btn-sm"
          to={`/orders/${row.receipt}?${EXTEND}`}
          onClick={(event) => event.stopPropagation()}
        >
          Extend ship-by date
        </Link>
      )}
    </Mini>
  );
}

function PrepareReviewMini({ row }: { row: OrderRow }) {
  const { busy, refusal, run } = useReceiptAction(row.receipt);
  return (
    <Mini title={row.next_step.body} body={null} error={refusal}>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={busy}
        onClick={stopping(() => void run(() => prepareReviewRequest(row.receipt)))}
      >
        Prepare review request
      </button>
    </Mini>
  );
}

/** A reply the app couldn't read: happy asks for a review, not happy closes the order. */
function ReplyMini({ row }: { row: OrderRow }) {
  const { busy, refusal: error, run } = useReceiptAction(row.receipt);
  const read = (reading: "happy" | "unhappy") =>
    stopping(() => void run(() => readAs(row.receipt, reading)));
  return (
    <Mini title={row.next_step.title} body={row.next_step.body} quote error={error}>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={busy}
        onClick={read("happy")}
      >
        <SmileyIcon aria-hidden="true" />
        They're happy
      </button>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={busy}
        onClick={read("unhappy")}
      >
        <SmileySadIcon aria-hidden="true" />
        Not happy
      </button>
    </Mini>
  );
}

/** A Next card button the list can press: a message to send opens the order at it, Printify
 * opens the order there. The rest open the order. */
function ActionMini({ row }: { row: OrderRow }) {
  const [opened, setOpened] = useState(false);
  const { title, body, primary } = row.next_step;
  const look = row.group === "needs_you" ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm";
  const url = primary?.does === "printify" ? printifyUrl(primary.url, row.receipt) : null;
  return (
    <Mini title={title} body={body}>
      {primary?.does === "etsy" ? <ReviewLink row={row} look={look} /> : <Unsent row={row} />}
      {primary && url && (
        <button
          type="button"
          className={look}
          onClick={stopping(() => {
            window.open(url, "_blank", "noopener");
            setOpened(true);
          })}
        >
          {opened && <CheckIcon aria-hidden="true" />}
          {opened ? "Opened" : primary.label}
        </button>
      )}
    </Mini>
  );
}

/** The Next column: a condensed Next card, by the step the server picked. A due follow-up
 * shows its message and opens the order to send it; a reply the app couldn't read shows what they said;
 * Printify approval opens the order there. A custom order shows its card's title, body and
 * button. */
export function NextCell({ row }: { row: OrderRow }) {
  const step = row.next_step;
  const due = row.follow_up?.due;
  switch (step.kind) {
    case "printify_approval":
    case "custom":
      return <ActionMini row={row} />;
    case "due_message":
      return due ? (
        <DueMini row={row} kind={due} step={step} />
      ) : (
        <Mini title={row.next} body={null} />
      );
    case "on_its_way":
      return (
        <Mini title={step.title} body={null}>
          {row.outbox && <OutboxNote going={row.outbox} />}
        </Mini>
      );
    case "ship_by":
      return <ShipByMini row={row} />;
    case "reply":
      return <ReplyMini row={row} />;
    case "review_request":
      return <PrepareReviewMini row={row} />;
    default:
      return (
        <Mini title={nextLine(row)} body={null}>
          <Unsent row={row} />
        </Mini>
      );
  }
}
