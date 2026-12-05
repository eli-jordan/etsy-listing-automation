import { ChatCircleTextIcon } from "@phosphor-icons/react/dist/csr/ChatCircleText";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { SmileySadIcon } from "@phosphor-icons/react/dist/csr/SmileySad";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { useState, type MouseEvent, type ReactNode } from "react";
import {
  markHandled,
  markSent,
  readAs,
  type FollowUpKind,
  type FollowUpRow,
} from "../../api/followUps";
import type { NextAction, OrderRow } from "../../api/orders";
import { copyText } from "../../clipboard";
import { dueTitle } from "../followUps/followUpText";
import { etsyAppUrl, openOnEtsy } from "../followUps/send";
import { etsyOrderUrl, PRINTIFY_ORDERS_URL } from "./links";
import { buyerName } from "./orderText";
import { announceOrdersChanged } from "./useOrderList";

/** Which kind of order a row is, at a glance: a design made per order, or a stock design. */
export function OrderKind({ custom }: { custom: boolean }) {
  return custom ? (
    <span className="tag tag-accent-2 fu-kind" title="Designed per order from the buyer's photo">
      <PaintBrushIcon aria-hidden="true" />
      Custom
    </span>
  ) : (
    <span className="tag tag-neutral fu-kind" title="A stock design, followed up after it ships">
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

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = (action: () => Promise<FollowUpRow>) => {
    setBusy(true);
    setError("");
    action()
      .then(() => announceOrdersChanged())
      .catch((failure: unknown) =>
        setError(failure instanceof Error ? failure.message : "That didn't work."),
      )
      .finally(() => setBusy(false));
  };
  return { busy, error, run };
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
    <span className="fu-mini">
      <span className="fu-mini__title">{title}</span>
      {body && (
        <span className={quote ? "fu-mini__body fu-mini__body--quote" : "fu-mini__body"}>
          {body}
        </span>
      )}
      {children && <span className="fu-mini__actions">{children}</span>}
      {error && (
        <span className="fu-mini__error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

function DueMini({ row, kind, message }: { row: OrderRow; kind: FollowUpKind; message: string }) {
  const { busy, error, run } = useAction();
  const [opened, setOpened] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <Mini title={dueTitle(kind, buyerName(row.buyer_first_name))} body={message} error={error}>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={busy}
        title="Opens the order on Etsy; Studio assist fills in the message"
        onClick={stopping(() => {
          openOnEtsy(row.receipt, kind);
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
        onClick={stopping(() => run(() => markSent(row.receipt, kind)))}
      >
        Mark as sent
      </button>
    </Mini>
  );
}

function ReplyMini({ row, answer }: { row: OrderRow; answer: boolean }) {
  const { busy, error, run } = useAction();
  const name = buyerName(row.buyer_first_name);
  const happy = (label: string, look: string) => (
    <button
      type="button"
      className={`btn ${look} btn-sm`}
      disabled={busy}
      onClick={stopping(() => run(() => readAs(row.receipt, "happy")))}
    >
      <SmileyIcon aria-hidden="true" />
      {label}
    </button>
  );
  return (
    <Mini
      title={answer ? `Answer ${name}` : `Is ${name} happy?`}
      body={row.next}
      quote
      error={error}
    >
      {answer ? (
        <>
          <a
            className="btn btn-primary btn-sm"
            href={etsyAppUrl(row.receipt, null)}
            target="_blank"
            rel="noreferrer"
            onClick={(event) => event.stopPropagation()}
          >
            <ChatCircleTextIcon aria-hidden="true" />
            Reply on Etsy
          </a>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy}
            onClick={stopping(() => run(() => markHandled(row.receipt)))}
          >
            <CheckIcon aria-hidden="true" />
            Handled
          </button>
        </>
      ) : (
        <>
          {happy("They're happy", "btn-primary")}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy}
            onClick={stopping(() => run(() => readAs(row.receipt, "unhappy")))}
          >
            <SmileySadIcon aria-hidden="true" />
            Not happy
          </button>
        </>
      )}
    </Mini>
  );
}

/** A custom order's Next card button, where the list can press it: a send through the
 * extension, or the order in Printify. The rest open the order. */
function actionUrl(receipt: number, action: NextAction): string | null {
  if (action.does === "etsy") return etsyOrderUrl(receipt, action.message);
  if (action.does === "printify") return action.url ?? PRINTIFY_ORDERS_URL;
  return null;
}

function CustomMini({ row }: { row: OrderRow }) {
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
 * here; a reply that needs the seller shows what they said; a custom order its card's title,
 * body and button. Anything else says where the order stands. */
export function NextCell({ row }: { row: OrderRow }) {
  const followUp = row.follow_up;
  if (followUp?.due && followUp.message)
    return <DueMini row={row} kind={followUp.due} message={followUp.message} />;
  if (followUp?.reply_action)
    return <ReplyMini row={row} answer={followUp.reply_action === "reply"} />;
  if (row.custom && !followUp) return <CustomMini row={row} />;
  return <Mini title={row.next} body={null} />;
}
