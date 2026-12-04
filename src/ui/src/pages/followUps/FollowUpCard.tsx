import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ChatCircleTextIcon } from "@phosphor-icons/react/dist/csr/ChatCircleText";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { SmileySadIcon } from "@phosphor-icons/react/dist/csr/SmileySad";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  markHandled,
  markSent,
  readAs,
  skipMessage,
  unskipMessage,
  type FollowUpKind,
  type FollowUpList,
  type FollowUpRow,
} from "../../api/followUps";
import { etsyOrderUrl } from "../orders/links";
import { since } from "../orders/orderText";
import { dueText, KIND_TITLE, READING_LABEL, who } from "./followUpText";
import { Steps } from "./Steps";

export type Act = (action: () => Promise<FollowUpList>) => Promise<boolean>;

function OrderName({ row }: { row: FollowUpRow }) {
  return (
    <div className="fu-who">
      <span className="fu-who__name">
        <strong>{who(row)}</strong>
        <a
          className="fu-who__receipt co-num"
          href={etsyOrderUrl(row.receipt)}
          target="_blank"
          rel="noreferrer"
          title="Open the order on Etsy"
        >
          #{row.receipt}
        </a>
        {row.custom && (
          <Link className="tag tag-neutral" to={`/orders/${row.receipt}`}>
            Custom order
          </Link>
        )}
      </span>
      {row.product && <span className="fu-who__product">{row.product}</span>}
    </div>
  );
}

function Quote({ row, now }: { row: FollowUpRow; now: number }) {
  if (!row.reply) return null;
  return (
    <figure className="fu-quote">
      <blockquote>“{row.reply.text}”</blockquote>
      <figcaption className="co-muted co-small">
        {`${who(row)}, ${since(row.reply.at, now).toLowerCase()}`}
      </figcaption>
    </figure>
  );
}

/** A message to send now: what it says, and one click to send it through Etsy. */
export function ToSendCard({
  row,
  act,
  now,
  phone,
  focused,
}: {
  row: FollowUpRow;
  act: Act;
  now: number;
  phone: boolean;
  focused: boolean;
}) {
  const kind = row.due as FollowUpKind;
  const [opened, setOpened] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  function send() {
    window.open(etsyOrderUrl(row.receipt, kind), "_blank", "noopener");
    setOpened(true);
  }

  function copy() {
    void navigator.clipboard?.writeText(row.message ?? "").then(() => setCopied(true));
  }

  function run(action: () => Promise<FollowUpList>) {
    setBusy(true);
    void act(action).finally(() => setBusy(false));
  }

  return (
    <article
      className={`fu-card${focused ? " fu-card--focused" : ""}`}
      id={`follow-up-${row.receipt}`}
    >
      <header className="fu-card__head">
        <OrderName row={row} />
        <Steps steps={row.steps} />
      </header>
      <div className="fu-card__kind">
        <span className="tag tag-accent">{KIND_TITLE[kind]}</span>
        <span className="co-muted co-small">{dueText(row, now)}</span>
      </div>
      {kind === "review-request" && <Quote row={row} now={now} />}
      <p className="fu-message">{row.message}</p>
      <div className="fu-card__actions">
        {!phone && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={send}>
            <PaperPlaneTiltIcon aria-hidden="true" />
            Send on Etsy
          </button>
        )}
        <button
          type="button"
          className={phone ? "btn btn-primary" : "btn btn-secondary"}
          disabled={busy}
          onClick={copy}
        >
          {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
          {copied ? "Copied" : "Copy message"}
        </button>
        <span className="fu-card__spacer" />
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          title="You sent it another way"
          onClick={() => run(() => markSent(row.receipt, kind))}
        >
          Mark as sent
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => run(() => skipMessage(row.receipt, kind))}
        >
          Skip
        </button>
      </div>
      {opened && (
        <p className="fu-note" role="status">
          Opened the order on Etsy. Open the conversation with {who(row)} from it: Studio assist
          fills in the message, and this moves on once you press Send.
        </p>
      )}
      {phone && (
        <p className="fu-note">
          Paste it into your conversation with {who(row)} in the Etsy app, then mark it as sent. On
          your computer, Studio assist fills it in for you.
        </p>
      )}
    </article>
  );
}

/** A reply the seller must see to: read it, confirm how it reads, or answer the buyer. */
export function NeedsYouCard({
  row,
  act,
  now,
  focused,
}: {
  row: FollowUpRow;
  act: Act;
  now: number;
  focused: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const reply = row.reply;

  function run(action: () => Promise<FollowUpList>) {
    setBusy(true);
    void act(action).finally(() => setBusy(false));
  }

  const happy = (
    <button
      type="button"
      className={row.reply_action === "reply" ? "btn btn-ghost" : "btn btn-primary"}
      disabled={busy}
      onClick={() => run(() => readAs(row.receipt, "happy"))}
    >
      <SmileyIcon aria-hidden="true" />
      {row.reply_action === "reply" ? "They're happy after all" : "They're happy"}
    </button>
  );

  return (
    <article
      className={`fu-card fu-card--needs${focused ? " fu-card--focused" : ""}`}
      id={`follow-up-${row.receipt}`}
    >
      <header className="fu-card__head">
        <OrderName row={row} />
        <Steps steps={row.steps} />
      </header>
      <Quote row={row} now={now} />
      {reply?.reading && (
        <p className="fu-reading co-small">
          <span className="co-muted">
            {reply.read_by === "seller" ? "You read it as " : "Reads as "}
          </span>
          <strong>{READING_LABEL[reply.reading]}</strong>
          {reply.note && reply.read_by === "ai" && (
            <span className="co-muted"> · {reply.note}</span>
          )}
        </p>
      )}
      {!reply?.reading && reply?.read_error && (
        <p className="fu-reading co-small co-muted">
          Couldn't read it automatically: {reply.read_error}
        </p>
      )}
      <div className="fu-card__actions">
        {row.reply_action === "reply" ? (
          <>
            <a
              className="btn btn-primary"
              href={etsyOrderUrl(row.receipt)}
              target="_blank"
              rel="noreferrer"
            >
              <ChatCircleTextIcon aria-hidden="true" />
              Reply on Etsy
            </a>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => run(() => markHandled(row.receipt))}
            >
              <CheckIcon aria-hidden="true" />
              Handled
            </button>
            <span className="fu-card__spacer" />
            {happy}
          </>
        ) : (
          <>
            {happy}
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => run(() => readAs(row.receipt, "unhappy"))}
            >
              <SmileySadIcon aria-hidden="true" />
              Not happy
            </button>
          </>
        )}
      </div>
    </article>
  );
}

/** One line for an order waiting on the parcel or the buyer, or done. */
export function FollowUpLine({
  row,
  act,
  focused,
}: {
  row: FollowUpRow;
  act: Act;
  focused: boolean;
}) {
  const parcel = row.parcels.at(-1);
  const skipped = row.steps.find((s) => s.state === "skipped" && s.note === "Skipped");
  return (
    <li className={`fu-line${focused ? " fu-card--focused" : ""}`} id={`follow-up-${row.receipt}`}>
      <OrderName row={row} />
      <Steps steps={row.steps} />
      <span className="fu-line__status">
        <span className="co-small">{row.label}</span>
        {row.review && (
          <span className="fu-stars" aria-label={`${row.review.rating} stars`}>
            {"★".repeat(row.review.rating)}
          </span>
        )}
        {row.label === "On the way" && parcel?.url && (
          <a className="co-small" href={parcel.url} target="_blank" rel="noreferrer">
            Track
          </a>
        )}
        {skipped && (
          <button
            type="button"
            className="btn btn-ghost btn-sm fu-undo"
            title={`Undo skipping the ${skipped.title.toLowerCase()}`}
            onClick={() => void act(() => unskipMessage(row.receipt, skipped.kind))}
          >
            <ArrowCounterClockwiseIcon aria-hidden="true" />
            Undo skip
          </button>
        )}
      </span>
    </li>
  );
}
