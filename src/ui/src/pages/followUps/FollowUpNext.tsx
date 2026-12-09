import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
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
import type { OrderPage } from "../../api/orders";
import { copyText } from "../../clipboard";
import { PrintifyApprovalLink } from "../orders/PrintifyApprovalLink";
import { dueTitle, READING_LABEL, who } from "./followUpText";
import { etsyAppUrl, openOnEtsy } from "./send";
import { type Run, useRun } from "./useRun";
import {
  FOLLOW_UP_NEXT,
  LINK,
  NEXT_ACTIONS,
  NEXT_BODY,
  NEXT_TITLE,
  QUIET,
  QUOTE,
  QUOTE_TEXT,
  REFUSED,
} from "../orders/ui";

function hint({
  phone,
  opened,
  copied,
  name,
  linked,
}: {
  phone: boolean;
  opened: boolean;
  copied: boolean;
  name: string;
  linked: boolean;
}): string {
  if (phone && copied)
    return `Copied. Paste it into your conversation with ${name} and send it. This moves on once the app reads the conversation.`;
  if (phone)
    return linked
      ? `Copies the message and opens your conversation with ${name}. Paste it and send it; this moves on once the app reads the conversation.`
      : `Copies the message and opens Etsy Messages. Find ${name}, then paste and send it.`;
  if (opened)
    return linked
      ? `Opened the conversation with ${name}. Use Studio assist to insert the message, then press Send.`
      : `Opened the order on Etsy. Open the conversation with ${name} and use Studio assist to insert the message.`;
  return "Studio assist fills it into the Etsy conversation, and this moves on once you press Send there.";
}

const LOOKS = {
  primary: "btn btn-primary",
  secondary: "btn btn-secondary",
  ghost: "btn btn-ghost",
  quiet: "btn btn-ghost btn-sm",
} as const;

const Running = createContext<{ busy: boolean; run: Run }>({ busy: false, run: () => undefined });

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
  action: () => Promise<OrderPage>;
  children: ReactNode;
}) {
  const { busy, run } = useContext(Running);
  return (
    <button
      type="button"
      className={LOOKS[look]}
      disabled={busy}
      title={title}
      onClick={() => run(action)}
    >
      {Icon && <Icon aria-hidden="true" />}
      {children}
    </button>
  );
}

/** The order page's Next card once follow-ups have the order: the message due now and how to
 * send it, a reply that needs the seller, or where things stand. */
export function FollowUpNext({
  page,
  phone,
  onChange,
}: {
  page: OrderPage;
  phone: boolean;
  onChange: (page: OrderPage) => void;
}) {
  const row = page.follow_up;
  const { busy, refusal, run } = useRun(onChange);
  let body;
  if (row.printify_approval_url)
    body = (
      <PrintifyApproval
        url={row.printify_approval_url}
        next={row.next}
        receipt={page.receipt}
        phone={phone}
      />
    );
  else if (row.due && row.message)
    body = <DueMessage page={page} kind={row.due} message={row.message} phone={phone} />;
  else if (row.reply_action && row.reply) body = <ReplyNeeds page={page} />;
  else body = <Standing page={page} />;
  return (
    <section className={FOLLOW_UP_NEXT} aria-label="Next step">
      <Running.Provider value={{ busy, run }}>{body}</Running.Provider>
      {refusal && (
        <p className={REFUSED} role="alert">
          {refusal}
        </p>
      )}
    </section>
  );
}

function PrintifyApproval({
  url,
  next,
  receipt,
  phone,
}: {
  url: string;
  next: string;
  receipt: number;
  phone: boolean;
}) {
  return (
    <>
      <div>
        <span className="eyebrow text-accent-700">Next</span>
        <h2 className={NEXT_TITLE}>Approve the order in Printify</h2>
      </div>
      <p className={NEXT_BODY}>{next}</p>
      <div className={`items-center ${NEXT_ACTIONS}`}>
        <PrintifyApprovalLink url={url} receipt={receipt} phone={phone} />
      </div>
    </>
  );
}

function DueMessage({
  page,
  kind,
  message,
  phone,
}: {
  page: OrderPage;
  kind: FollowUpKind;
  message: string;
  phone: boolean;
}) {
  const { busy } = useContext(Running);
  const [opened, setOpened] = useState(false);
  const [copied, setCopied] = useState(false);
  const name = who(page);
  const copy = () => void copyText(message).then(setCopied);
  return (
    <>
      <div>
        <span className="eyebrow text-accent-700">Next</span>
        <h2 className={NEXT_TITLE}>{dueTitle(kind, name)}</h2>
      </div>
      <p className="m-0 max-h-[300px] overflow-auto whitespace-pre-wrap rounded-sm border border-divider bg-bg px-4 py-3 text-md leading-[1.5] [overflow-wrap:anywhere]">
        {message}
      </p>
      <div className={`items-center ${NEXT_ACTIONS}`}>
        {phone ? (
          <>
            <a
              className="btn btn-primary"
              href={etsyAppUrl(page.conversation_id)}
              target="_blank"
              rel="noreferrer"
              onClick={copy}
            >
              <ArrowSquareOutIcon aria-hidden="true" />
              Copy &amp; open in Etsy
            </a>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => {
                openOnEtsy(page.receipt, kind, page.conversation_id);
                setOpened(true);
              }}
            >
              <PaperPlaneTiltIcon aria-hidden="true" />
              Send on Etsy
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={copy}>
              {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </>
        )}
      </div>
      <p
        className="m-0 text-md leading-[1.45] text-ink-muted"
        role={opened || copied ? "status" : undefined}
      >
        {hint({ phone, opened, copied, name, linked: page.conversation_id !== null })}
      </p>
      <div className={QUIET}>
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

/** A reply the app couldn't read: the seller says whether the buyer is happy. */
function ReplyNeeds({ page }: { page: OrderPage }) {
  const row = page.follow_up;
  const reply = row.reply;
  if (!reply) return null;
  const name = who(page);
  return (
    <>
      <div>
        <span className="eyebrow text-accent-700">Next</span>
        <h2 className={NEXT_TITLE}>Is {name} happy?</h2>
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
  return (
    <>
      <div>
        <span className="eyebrow text-accent-700">Follow-ups</span>
        <h2 className={NEXT_TITLE}>{row.label}</h2>
        <p className={NEXT_BODY}>
          {row.next}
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
      {(tracking || skipped || row.can_prepare_review_request) && (
        <div className={`items-center ${NEXT_ACTIONS}`}>
          {row.can_prepare_review_request && (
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
