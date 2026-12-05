import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ChatCircleTextIcon } from "@phosphor-icons/react/dist/csr/ChatCircleText";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { RobotIcon } from "@phosphor-icons/react/dist/csr/Robot";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { SmileySadIcon } from "@phosphor-icons/react/dist/csr/SmileySad";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { createContext, type ReactNode, useContext, useState } from "react";
import {
  markHandled,
  markSent,
  readAs,
  skipMessage,
  unskipMessage,
  type FollowUpEvent,
  type FollowUpKind,
  type FollowUpRow,
} from "../../api/followUps";
import { copyText } from "../../clipboard";
import { dayHeading, timeOfDay } from "../orders/orderText";
import { announceOrdersChanged } from "../orders/useOrderList";
import { READING_LABEL, who } from "./followUpText";
import { etsyAppUrl, openOnEtsy } from "./send";
import { Steps } from "./Steps";

function title(kind: FollowUpKind, name: string): string {
  if (kind === "shipped") return `Send ${name} the shipped note`;
  if (kind === "delivered") return `Check in with ${name}`;
  return `Ask ${name} for a review`;
}

type Run = (action: () => Promise<FollowUpRow>) => void;

function hint({
  phone,
  opened,
  copied,
  name,
}: {
  phone: boolean;
  opened: boolean;
  copied: boolean;
  name: string;
}): string {
  if (phone && copied)
    return `Copied. Paste it into your conversation with ${name}, send it, then mark it sent here.`;
  if (phone)
    return `Copies the message and opens your conversation with ${name} in the Sell on Etsy app. Paste it, send it, then mark it sent here.`;
  if (opened)
    return `Opened the order on Etsy. Open the conversation with ${name}: Studio assist fills in the message, and this moves on once you press Send.`;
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
  action: () => Promise<FollowUpRow>;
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

/** Runs a follow-up action, then shows the order as the server answers it. */
function useRun(onChange: (row: FollowUpRow) => void) {
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState("");
  const run: Run = (action) => {
    setBusy(true);
    setRefusal("");
    action()
      .then((row) => {
        onChange(row);
        announceOrdersChanged();
      })
      .catch((failure: unknown) =>
        setRefusal(failure instanceof Error ? failure.message : "That didn't work."),
      )
      .finally(() => setBusy(false));
  };
  return { busy, refusal, run };
}

/** The order page's Next card once follow-ups have the order: the message due now and how to
 * send it, a reply that needs the seller, or where things stand. */
export function FollowUpNext({
  row,
  phone,
  onChange,
}: {
  row: FollowUpRow;
  phone: boolean;
  onChange: (row: FollowUpRow) => void;
}) {
  const { busy, refusal, run } = useRun(onChange);
  let body;
  if (row.due && row.message)
    body = <DueMessage row={row} kind={row.due} message={row.message} phone={phone} />;
  else if (row.reply_action && row.reply) body = <ReplyNeeds row={row} phone={phone} />;
  else body = <Standing row={row} />;
  return (
    <section
      className={row.group === "needs_you" ? "ox-next fu-next fu-next--needs" : "ox-next fu-next"}
      aria-label="Next step"
    >
      <Running.Provider value={{ busy, run }}>{body}</Running.Provider>
      {refusal && (
        <p className="ox-refused" role="alert">
          {refusal}
        </p>
      )}
    </section>
  );
}

function DueMessage({
  row,
  kind,
  message,
  phone,
}: {
  row: FollowUpRow;
  kind: FollowUpKind;
  message: string;
  phone: boolean;
}) {
  const { busy } = useContext(Running);
  const [opened, setOpened] = useState(false);
  const [copied, setCopied] = useState(false);
  const name = who(row);
  const copy = () => void copyText(message).then(setCopied);
  return (
    <>
      <div>
        <span className="ox-next__eyebrow">Next</span>
        <h2 className="ox-next__title">{title(kind, name)}</h2>
      </div>
      <p className="fu-message">{message}</p>
      <div className="ox-next__actions">
        {phone ? (
          <>
            <a
              className="btn btn-primary"
              href={etsyAppUrl(row.receipt, row.conversation_id)}
              target="_blank"
              rel="noreferrer"
              onClick={copy}
            >
              <ArrowSquareOutIcon aria-hidden="true" />
              Copy &amp; open in Etsy
            </a>
            <Act look="secondary" icon={CheckIcon} action={() => markSent(row.receipt, kind)}>
              Mark as sent
            </Act>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => {
                openOnEtsy(row.receipt, kind);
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
      <p className="fu-hint" role={opened || copied ? "status" : undefined}>
        {hint({ phone, opened, copied, name })}
      </p>
      <div className="fu-quiet">
        {!phone && (
          <Act
            look="quiet"
            icon={CheckIcon}
            title="You sent it another way"
            action={() => markSent(row.receipt, kind)}
          >
            Mark as sent
          </Act>
        )}
        <Act look="quiet" action={() => skipMessage(row.receipt, kind)}>
          Skip this message
        </Act>
      </div>
    </>
  );
}

function ReplyNeeds({ row, phone }: { row: FollowUpRow; phone: boolean }) {
  const reply = row.reply;
  if (!reply) return null;
  const name = who(row);
  const answer = row.reply_action === "reply";
  return (
    <>
      <div>
        <span className="ox-next__eyebrow">Next</span>
        <h2 className="ox-next__title">{answer ? `Answer ${name}` : `Is ${name} happy?`}</h2>
      </div>
      <figure className="fu-quote">
        <blockquote>“{reply.text}”</blockquote>
        <figcaption className="co-small">
          {reply.reading ? (
            <>
              <span className="co-muted">
                {reply.read_by === "seller" ? "You read it as " : "Reads as "}
              </span>
              <strong>{READING_LABEL[reply.reading]}</strong>
              {reply.note && reply.read_by === "ai" && (
                <span className="co-muted"> · {reply.note}</span>
              )}
            </>
          ) : (
            <span className="co-muted">
              {reply.read_error
                ? `Couldn't read it automatically: ${reply.read_error}`
                : "Not read yet"}
            </span>
          )}
        </figcaption>
      </figure>
      {answer ? (
        <>
          <p className="ox-next__body">
            No review request goes to a buyer who isn't happy. Sort it out with {name}, then mark it
            handled.
          </p>
          <div className="ox-next__actions">
            <a
              className="btn btn-primary"
              href={etsyAppUrl(row.receipt, phone ? row.conversation_id : null)}
              target="_blank"
              rel="noreferrer"
            >
              <ChatCircleTextIcon aria-hidden="true" />
              Reply on Etsy
            </a>
            <Act look="secondary" icon={CheckIcon} action={() => markHandled(row.receipt)}>
              Handled
            </Act>
          </div>
          <div className="fu-quiet">
            <span className="co-muted co-small">Read it wrong?</span>
            <Act look="quiet" icon={SmileyIcon} action={() => readAs(row.receipt, "happy")}>
              They're happy after all
            </Act>
          </div>
        </>
      ) : (
        <div className="ox-next__actions">
          <Act look="primary" icon={SmileyIcon} action={() => readAs(row.receipt, "happy")}>
            They're happy
          </Act>
          <Act look="secondary" icon={SmileySadIcon} action={() => readAs(row.receipt, "unhappy")}>
            Not happy
          </Act>
        </div>
      )}
    </>
  );
}

function Standing({ row }: { row: FollowUpRow }) {
  const parcel = row.parcels.at(-1);
  const skipped = row.steps.find((s) => s.state === "skipped" && s.note === "Skipped");
  const tracking = parcel?.url && row.delivered_at === null && row.shipped_at !== null;
  return (
    <>
      <div>
        <span className="ox-next__eyebrow">Follow-ups</span>
        <h2 className="ox-next__title">{row.label}</h2>
        <p className="ox-next__body">
          {row.next}
          {row.review && (
            <span className="fu-stars" aria-label={`${row.review.rating} stars`}>
              {" "}
              {"★".repeat(row.review.rating)}
            </span>
          )}
        </p>
      </div>
      {row.review?.text && (
        <figure className="fu-quote">
          <blockquote>“{row.review.text}”</blockquote>
        </figure>
      )}
      {(tracking || skipped) && (
        <div className="ox-next__actions">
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
              action={() => unskipMessage(row.receipt, skipped.kind)}
            >
              Undo skipping the {skipped.title.toLowerCase()} message
            </Act>
          )}
        </div>
      )}
    </>
  );
}

/** The three messages, each with what became of it. */
export function MessageSteps({ row }: { row: FollowUpRow }) {
  return (
    <section className="fu-steps-panel" aria-label="Follow-up messages">
      <h2 className="fu-panel-title">Follow-up messages</h2>
      <Steps steps={row.steps} />
    </section>
  );
}

function WhoIcon({ row, event }: { row: FollowUpRow; event: FollowUpEvent }) {
  if (event.who === "you") return <StorefrontIcon aria-hidden="true" />;
  if (event.who === "app") return <RobotIcon aria-hidden="true" />;
  return <>{who(row)[0]}</>;
}

function whoName(row: FollowUpRow, event: FollowUpEvent): string {
  if (event.who === "you") return "You";
  if (event.who === "app") return "App";
  return who(row);
}

/** A regular order's timeline, newest at the bottom like the custom order's. */
export function FollowUpTimeline({ row }: { row: FollowUpRow }) {
  const days = [...new Set(row.events.map((e) => dayHeading(e.at)))];
  return (
    <>
      <div className="ox-tl-bar">
        <h2>Timeline</h2>
      </div>
      <div className="ox-tl-scroll fu-tl-scroll">
        <ol className="ox-tl">
          {days.map((day) => (
            <li key={day} className="ox-tl__day">
              <span className="ox-tl__date">{day}</span>
              <ol>
                {row.events
                  .filter((e) => dayHeading(e.at) === day)
                  .map((e) => (
                    <li key={`${e.at}-${e.title}`} className={`ox-tl__item ox-tl__item--${e.who}`}>
                      <span className="ox-tl__icon">
                        <WhoIcon row={row} event={e} />
                      </span>
                      <div className="ox-tl__body">
                        <div className="ox-tl__head">
                          <span className="ox-tl__who">{whoName(row, e)}</span>
                          <span className="co-muted co-num">{timeOfDay(e.at)}</span>
                        </div>
                        <p className="ox-tl__title">{e.title}</p>
                        {e.detail && <p className="ox-tl__detail">{e.detail}</p>}
                      </div>
                    </li>
                  ))}
              </ol>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
