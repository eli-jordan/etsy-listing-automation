import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { SmileySadIcon } from "@phosphor-icons/react/dist/csr/SmileySad";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { createContext, type ReactNode, useContext, useState } from "react";
import {
  markSent,
  prepareReviewRequest,
  readAs,
  skipMessage,
  unskipMessage,
  type FollowUpKind,
} from "../../api/followUps";
import type { NextStep, OrderAnswer, OrderPage } from "../../api/orders";
import { copyText } from "../../clipboard";
import { PrintifyApprovalLink } from "../orders/PrintifyApprovalLink";
import { READING_LABEL, who } from "./followUpText";
import { EtsyHandOffButton } from "../orders/EtsyHandOffButton";
import { useEtsyHandOff } from "../orders/etsyHandOff";
import { ReviewButton } from "../orders/ReviewButton";
import { type RunOnReceipt, useReceiptAction } from "../orders/useOrderPage";
import {
  FOLLOW_UP_NEXT,
  LINK,
  NEXT_ACTIONS,
  NEXT_BODY,
  NEXT_TITLE,
  QUIET,
  QUOTE,
  QUOTE_TEXT,
} from "../orders/ui";
import { ErrorText } from "../../components/ui/ErrorText";

const LOOKS = {
  primary: "btn btn-primary",
  secondary: "btn btn-secondary",
  ghost: "btn btn-ghost",
  quiet: "btn btn-ghost btn-sm",
} as const;

const Running = createContext<{ busy: boolean; run: RunOnReceipt }>({
  busy: false,
  run: () => Promise.resolve(""),
});

/** A button that runs a follow-up action; disabled while one runs. */
function Act({
  look,
  icon: Icon,
  title,
  action,
  children,
}: {
  look: keyof typeof LOOKS;
  icon?: typeof CheckIcon;
  title?: string;
  action: () => OrderAnswer;
  children: ReactNode;
}) {
  const { busy, run } = useContext(Running);
  return (
    <button
      type="button"
      className={LOOKS[look]}
      disabled={busy}
      title={title}
      onClick={() => void run(action)}
    >
      {Icon && <Icon aria-hidden="true" />}
      {children}
    </button>
  );
}

/** The order page's Next card once follow-ups have the order: the message due now and how to
 * send it, a reply that needs the seller, or where things stand. */
export function FollowUpNext({ page }: { page: OrderPage }) {
  const { busy, refusal, run } = useReceiptAction(page.receipt);
  return (
    <section className={FOLLOW_UP_NEXT} aria-label="Next step">
      <Running.Provider value={{ busy, run }}>
        <StepBody page={page} />
      </Running.Provider>
      {refusal && <ErrorText>{refusal}</ErrorText>}
    </section>
  );
}

/** The step the server picked, with the buttons its kind brings. */
function StepBody({ page }: { page: OrderPage }) {
  const step = page.next_step;
  const due = page.follow_up.due;
  switch (step.kind) {
    case "printify_approval":
      return <PrintifyApproval step={step} receipt={page.receipt} />;
    case "due_message":
      return due ? <DueMessage page={page} kind={due} /> : <Standing page={page} />;
    case "reply":
      return <ReplyNeeds page={page} />;
    default:
      return <Standing page={page} />;
  }
}

function PrintifyApproval({ step, receipt }: { step: NextStep; receipt: number }) {
  return (
    <>
      <div>
        <span className="eyebrow text-accent-700">Next</span>
        <h2 className={NEXT_TITLE}>{step.title}</h2>
      </div>
      <p className={NEXT_BODY}>{step.body}</p>
      <div className={`items-center ${NEXT_ACTIONS}`}>
        <PrintifyApprovalLink url={step.primary?.url} receipt={receipt} />
      </div>
    </>
  );
}

/** The due message waits at the end of the timeline, below the conversation, where the seller
 * reads it, edits it and sends it, unless the server hands it off to Etsy. */
function DueMessage({ page, kind }: { page: OrderPage; kind: FollowUpKind }) {
  const { title, message } = page.next_step;
  const { busy } = useContext(Running);
  return (
    <>
      <div>
        <span className="eyebrow text-accent-700">Next</span>
        <h2 className={NEXT_TITLE}>{title}</h2>
      </div>
      {message?.review ? (
        <ReviewButton label={message.review} error={message.error} disabled={busy} />
      ) : (
        <HandOff page={page} kind={kind} />
      )}
      <div className="quiet-ways">
        <Act
          look="quiet"
          icon={CheckIcon}
          title="You sent it another way"
          action={() => markSent(page.receipt, kind)}
        >
          Mark as sent
        </Act>
        <Act look="quiet" action={() => skipMessage(page.receipt, kind)}>
          Skip this message
        </Act>
      </div>
    </>
  );
}

function HandOff({ page, kind }: { page: OrderPage; kind: FollowUpKind }) {
  const { title, body: message } = page.next_step;
  const { busy } = useContext(Running);
  const [copied, setCopied] = useState(false);
  const sending = useEtsyHandOff(
    { part: "follow_up", receipt: page.receipt, message: kind, words: message, name: who(page) },
    { conversation: page.conversation_id, step: title },
  );
  const { how } = sending.handOff;
  return (
    <>
      <p className="m-0 max-h-[300px] overflow-auto whitespace-pre-wrap rounded-sm border border-divider bg-bg px-4 py-3 text-md leading-[1.5] [overflow-wrap:anywhere]">
        {message}
      </p>
      <div className={`items-center ${NEXT_ACTIONS}`}>
        <EtsyHandOffButton sending={sending} className="btn btn-primary" disabled={busy} />
        {how === "open" && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={() => void copyText(message).then(setCopied)}
          >
            {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
            {copied ? "Copied" : "Copy"}
          </button>
        )}
      </div>
      <p
        className="m-0 text-md leading-[1.45] text-ink-muted"
        role={sending.pressed || copied ? "status" : undefined}
      >
        {sending.told}
      </p>
    </>
  );
}

/** A reply the app couldn't read: the seller says whether the buyer is happy. */
function ReplyNeeds({ page }: { page: OrderPage }) {
  const row = page.follow_up;
  const reply = row.reply;
  if (!reply) return null;
  return (
    <>
      <div>
        <span className="eyebrow text-accent-700">Next</span>
        <h2 className={NEXT_TITLE}>{page.next_step.title}</h2>
      </div>
      <figure className={QUOTE}>
        <blockquote className={QUOTE_TEXT}>“{reply.text}”</blockquote>
        <figcaption className="text-sm text-ink-soft">
          {reply.read_error
            ? `Couldn't read it automatically: ${reply.read_error}`
            : "Not read yet"}
        </figcaption>
      </figure>
      <p className={NEXT_BODY}>
        A happy buyer gets the review request; otherwise the order closes.
      </p>
      <div className={`items-center ${NEXT_ACTIONS}`}>
        <Act look="primary" icon={SmileyIcon} action={() => readAs(page.receipt, "happy")}>
          They're happy
        </Act>
        <Act look="secondary" icon={SmileySadIcon} action={() => readAs(page.receipt, "unhappy")}>
          Not happy
        </Act>
      </div>
    </>
  );
}

/** A reply that didn't read as happy closed the order: what they said and how it read, and
 * the seller's way to say they're happy after all. */
function ClosedReply({ page }: { page: OrderPage }) {
  const row = page.follow_up;
  const reply = row.reply;
  if (row.standing !== "closed" || !reply?.reading) return null;
  return (
    <>
      <figure className={QUOTE}>
        <blockquote className={QUOTE_TEXT}>“{reply.text}”</blockquote>
        <figcaption className="text-sm">
          <span className="text-ink-soft">
            {reply.read_by === "seller" ? "You read it as " : "Reads as "}
          </span>
          <strong>{READING_LABEL[reply.reading]}</strong>
          {reply.note && reply.read_by === "ai" && (
            <span className="text-ink-soft"> · {reply.note}</span>
          )}
        </figcaption>
      </figure>
      <div className={QUIET}>
        <span className="text-ink-soft text-sm">Read it wrong?</span>
        <Act look="quiet" icon={SmileyIcon} action={() => readAs(page.receipt, "happy")}>
          They're happy after all
        </Act>
      </div>
    </>
  );
}

function Standing({ page }: { page: OrderPage }) {
  const row = page.follow_up;
  const parcel = row.parcels.at(-1);
  const skipped = row.steps.find((s) => s.skipped === "seller");
  const tracking = parcel?.url && row.delivered_at === null && row.shipped_at !== null;
  const review = page.next_step.kind === "review_request";
  return (
    <>
      <div>
        <span className="eyebrow text-accent-700">Follow-ups</span>
        <h2 className={NEXT_TITLE}>{page.next_step.title}</h2>
        <p className={`${NEXT_BODY} empty:hidden`}>
          {page.next_step.body}
          {row.review && (
            <span className="tracking-[1px] text-accent" aria-label={`${row.review.rating} stars`}>
              {" "}
              {"★".repeat(row.review.rating)}
            </span>
          )}
        </p>
      </div>
      <ClosedReply page={page} />
      {row.review?.text && (
        <figure className={QUOTE}>
          <blockquote className={QUOTE_TEXT}>“{row.review.text}”</blockquote>
        </figure>
      )}
      {row.standing === "reading" && row.thread_link && (
        <a className={LINK} href={row.thread_link} target="_blank" rel="noreferrer">
          <ArrowSquareOutIcon aria-hidden="true" /> Open the order's thread in T3 Code
        </a>
      )}
      {(tracking || skipped || review) && (
        <div className={`items-center ${NEXT_ACTIONS}`}>
          {review && (
            <Act look="secondary" action={() => prepareReviewRequest(page.receipt)}>
              Prepare review request
            </Act>
          )}
          {tracking && parcel?.url && (
            <a className="btn btn-secondary" href={parcel.url} target="_blank" rel="noreferrer">
              <TruckIcon aria-hidden="true" />
              Track on {parcel.carrier || "the carrier's site"}
            </a>
          )}
          {skipped && (
            <Act
              look="ghost"
              icon={ArrowCounterClockwiseIcon}
              action={() => unskipMessage(page.receipt, skipped.kind)}
            >
              Undo skipping the {skipped.title.toLowerCase()} message
            </Act>
          )}
        </div>
      )}
    </>
  );
}
