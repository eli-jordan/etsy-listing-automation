import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { SmileySadIcon } from "@phosphor-icons/react/dist/csr/SmileySad";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { useState, type MouseEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { markSent, prepareReviewRequest, readAs, type FollowUpKind } from "../../api/followUps";
import type { NextStep, OrderRow } from "../../api/orders";
import { copyText } from "../../clipboard";
import { EXTEND } from "./extension";
import { nextLine } from "./orderText";
import { EtsyHandOffButton } from "./EtsyHandOffButton";
import { useEtsyHandOff } from "./etsyHandOff";
import { useReceiptAction } from "./useOrderPage";
import { PRINTIFY_ORDERS_URL } from "./links";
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

function DueMini({ row, kind, step }: { row: OrderRow; kind: FollowUpKind; step: NextStep }) {
  const message = step.body;
  const { busy, refusal: error, run } = useReceiptAction(row.receipt);
  const [copied, setCopied] = useState(false);
  const sending = useEtsyHandOff(
    {
      part: "follow_up",
      receipt: row.receipt,
      message: kind,
      words: message,
      name: row.buyer_first_name ?? `Order #${row.receipt}`,
    },
    { conversation: row.follow_up?.conversation_id ?? null, step: step.title },
  );
  return (
    <Mini title={step.title} body={message} error={error}>
      <EtsyHandOffButton
        sending={sending}
        className="btn btn-primary btn-sm"
        disabled={busy}
        compact
        title="Open Etsy and use the Listings extension to insert the message"
      />
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={busy}
        onClick={stopping(() => void copyText(message).then(setCopied))}
      >
        {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
        {copied ? "Copied" : "Copy"}
      </button>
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
      <Link
        className="btn btn-primary btn-sm"
        to={`/orders/${row.receipt}?${EXTEND}`}
        onClick={(event) => event.stopPropagation()}
      >
        Extend ship-by date
      </Link>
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

/** A Next card button the list can press: a send through the extension, as `etsyHandOff` hands
 * it off, or the order in Printify. The rest open the order. */
function ActionMini({ row }: { row: OrderRow }) {
  const [opened, setOpened] = useState(false);
  const { title, body, primary } = row.next_step;
  const look = row.group === "needs_you" ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm";
  const sending = useEtsyHandOff(
    {
      part: "custom",
      receipt: row.receipt,
      message: primary?.message,
      label: primary?.label ?? "",
    },
    { conversation: row.follow_up?.conversation_id ?? null, step: title },
  );
  const url = primary?.does === "printify" ? (primary.url ?? PRINTIFY_ORDERS_URL) : null;
  return (
    <Mini title={title} body={body}>
      {primary?.does === "etsy" && (
        <EtsyHandOffButton sending={sending} className={look} compact icon={false} />
      )}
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
 * shows its message and sends from here; a reply the app couldn't read shows what they said;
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
    case "ship_by":
      return <ShipByMini row={row} />;
    case "reply":
      return <ReplyMini row={row} />;
    case "review_request":
      return <PrepareReviewMini row={row} />;
    default:
      return <Mini title={nextLine(row)} body={null} />;
  }
}
