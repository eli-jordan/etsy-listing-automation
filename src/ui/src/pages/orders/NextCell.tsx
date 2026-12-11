import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { SmileySadIcon } from "@phosphor-icons/react/dist/csr/SmileySad";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { useState, type MouseEvent, type ReactNode } from "react";
import { markSent, prepareReviewRequest, readAs, type FollowUpKind } from "../../api/followUps";
import type { NextAction, OrderRow } from "../../api/orders";
import { copyText } from "../../clipboard";
import { dueTitle } from "../followUps/followUpText";
import { openOnEtsy } from "../followUps/send";
import { useReceiptAction } from "./useOrderPage";
import { etsyOrderUrl, PRINTIFY_ORDERS_URL } from "./links";
import { buyerName } from "./orderText";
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
      <span className="font-semibold text-text">{title}</span>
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

function DueMini({ row, kind, message }: { row: OrderRow; kind: FollowUpKind; message: string }) {
  const { busy, refusal: error, run } = useReceiptAction(row.receipt);
  const [opened, setOpened] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <Mini title={dueTitle(kind, buyerName(row.buyer_first_name))} body={message} error={error}>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={busy}
        title="Open Etsy and use Studio assist to insert the message"
        onClick={stopping(() => {
          openOnEtsy(row.receipt, kind, row.follow_up?.conversation_id ?? null);
          setOpened(true);
        })}
      >
        {opened ? <CheckIcon aria-hidden="true" /> : <PaperPlaneTiltIcon aria-hidden="true" />}
        {opened ? "Opened on Etsy" : "Send on Etsy"}
      </button>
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

function PrepareReviewMini({ row }: { row: OrderRow }) {
  const { busy, refusal, run } = useReceiptAction(row.receipt);
  return (
    <Mini title={row.next} body={null} error={refusal}>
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
    <Mini
      title={`Is ${buyerName(row.buyer_first_name)} happy?`}
      body={row.next}
      quote
      error={error}
    >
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

/** A Next card button the list can press: a send through the
 * extension, or the order in Printify. The rest open the order. */
function actionUrl(receipt: number, action: NextAction): string | null {
  if (action.does === "etsy") return etsyOrderUrl(receipt, action.message);
  if (action.does === "printify") return action.url ?? PRINTIFY_ORDERS_URL;
  return null;
}

function ActionMini({ row }: { row: OrderRow }) {
  const [opened, setOpened] = useState(false);
  const url = row.action ? actionUrl(row.receipt, row.action) : null;
  return (
    <Mini title={row.next} body={row.next_body ?? null}>
      {row.action && url && (
        <button
          type="button"
          className={
            row.group === "needs_you" ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm"
          }
          onClick={stopping(() => {
            window.open(url, "_blank", "noopener");
            setOpened(true);
          })}
        >
          {opened && <CheckIcon aria-hidden="true" />}
          {opened ? "Opened" : row.action.label}
        </button>
      )}
    </Mini>
  );
}

/** The Next column: a condensed Next card. A due follow-up shows its message and sends from
 * here; a reply the app couldn't read shows what they said; Printify approval opens the order
 * there. A custom order shows its card's title, body and button. */
export function NextCell({ row }: { row: OrderRow }) {
  if (row.phase === "custom" || row.action) return <ActionMini row={row} />;
  const followUp = row.follow_up;
  if (followUp?.due && followUp.message)
    return <DueMini row={row} kind={followUp.due} message={followUp.message} />;
  if (followUp?.reply_action) return <ReplyMini row={row} />;
  if (followUp?.can_prepare_review_request) return <PrepareReviewMini row={row} />;
  return <Mini title={row.next} body={null} />;
}
