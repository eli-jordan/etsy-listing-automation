// The message the order sends next, last in its timeline (ADR-0080): the draft to edit and
// send, then the approved message on its way through the extension, until the conversation
// shows it.
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { useEffect, useState, type ReactNode } from "react";
import {
  approveMessage,
  cancelMessage,
  type OrderDraft,
  type OrderOutgoing,
  type OrderPage,
} from "../../api/orders";
import type { FollowUpKind } from "../../api/followUps";
import { ErrorText } from "../../components/ui/ErrorText";
import { EtsyHandOffButton } from "./EtsyHandOffButton";
import { useEtsyHandOff, type Sending } from "./etsyHandOff";
import { etsyConversationUrl, etsyOrderUrl } from "./links";
import { proofPictures } from "./mainPictures";
import { dayHeading, timeOfDay } from "./orderText";
import {
  OUTGOING,
  scrollToOutgoing,
  useShipByDraft,
  type MessageKind,
  type ShipByDraft,
} from "./review";
import "./send.css";
import { useReceiptAction } from "./useOrderPage";

const EXTENSION = "The Listings extension";

const FOLLOW_UPS: readonly MessageKind[] = [
  "ship-by-extended",
  "shipped",
  "delivered",
  "review-request",
];

const isFollowUp = (kind: MessageKind): kind is FollowUpKind => FOLLOW_UPS.includes(kind);

/** "14:05", or "Mon 21 Dec 14:05" on another day. */
function when(iso: string): string {
  const today = new Date().toDateString() === new Date(iso).toDateString();
  return today ? timeOfDay(iso) : `${dayHeading(iso)} ${timeOfDay(iso)}`;
}

type Look = "draft" | "approved" | "offline" | "retrying" | "sent" | "failed";

/** What the entry shows, whichever record it comes from. */
interface Shown {
  kind: MessageKind;
  tag: string;
  text: string;
  attachments: OrderDraft["attachments"];
  shipBy: ShipByDraft | null;
}

const TONE: Record<string, string> = {
  sent: "text-accent-2-700",
  offline: "text-warning-ink",
  failed: "text-danger",
};

function Line({
  tone,
  icon,
  children,
  links,
}: {
  tone?: string | null;
  icon: ReactNode;
  children: ReactNode;
  links?: ReactNode;
}) {
  return (
    <div
      className={`mt-[6px] grid grid-cols-[14px_1fr] gap-x-[6px] gap-y-[2px] text-xs [align-items:start] [font-variant-numeric:tabular-nums] ${(tone && TONE[tone]) ?? "text-ink-soft"}`}
    >
      <span
        className="flex h-[1.5em] items-center justify-center [&_svg]:text-[13px]"
        aria-hidden="true"
      >
        {icon}
      </span>
      <span>{children}</span>
      {links && (
        <span className="col-start-2 mt-[2px] flex flex-wrap gap-x-[18px] gap-y-1">{links}</span>
      )}
    </div>
  );
}

/** A delivered message's line in the timeline: when it was approved and when it went. */
export function DeliveredLine({ approvedAt, sentAt }: { approvedAt: string; sentAt: string }) {
  return (
    <Line tone="sent" icon={<CheckIcon weight="bold" />}>
      Approved {when(approvedAt)} · Sent {when(sentAt)}
    </Line>
  );
}

function Pictures({ page, shown }: { page: OrderPage; shown: Shown }) {
  if (shown.attachments.length === 0) return null;
  const going = page.outgoing;
  const picked = page.custom?.order.current_version ?? null;
  const light = proofPictures(page, going ? going.version : picked);
  return (
    <div className="mb-2 flex gap-[6px]">
      {shown.attachments.map((picture) => (
        <img
          className="og-pic"
          key={picture.url}
          src={light?.[picture.role] ?? picture.url}
          alt={picture.role === "design" ? "The design" : "The design on the shirt"}
        />
      ))}
    </div>
  );
}

/** The read-only line above a ship-by note: the date it moves. */
function Also({ shipBy, moved }: { shipBy: ShipByDraft | null; moved: boolean }) {
  if (!shipBy) return null;
  const from = dayHeading(shipBy.from);
  const to = dayHeading(shipBy.to);
  return (
    <p className="mt-[6px] mb-0 flex items-center gap-[6px] text-xs text-ink-muted [&_svg]:flex-none [&_svg]:text-[14px]">
      <CalendarBlankIcon aria-hidden="true" />
      {moved
        ? `Moved Etsy's ship-by date from ${from} to ${to}`
        : `Moves Etsy's ship-by date from ${from} to ${to} when it sends`}
    </p>
  );
}

function Entry({
  look,
  shown,
  time,
  children,
}: {
  look: Look;
  shown: Shown;
  time: string;
  children: ReactNode;
}) {
  const pending = look !== "sent" && look !== "failed";
  return (
    <li
      id={OUTGOING}
      className="relative grid scroll-mt-4 grid-cols-[28px_1fr] gap-[10px] pb-3"
      aria-label="Message to send"
    >
      <span
        className={`grid size-[28px] place-items-center rounded-[50%] text-sm ${pending ? "text-text [border:1.5px_dashed_var(--ink-soft)]" : "bg-text text-bg"}`}
      >
        <StorefrontIcon weight="bold" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-[8px] text-sm">
          <span className="font-semibold">You</span>
          <span className="text-ink-soft [font-variant-numeric:tabular-nums]">{time}</span>
          <span className="tag">{shown.tag}</span>
        </div>
        <Also shipBy={shown.shipBy} moved={look === "sent"} />
        {children}
      </div>
    </li>
  );
}

function Message({ page, shown, look }: { page: OrderPage; shown: Shown; look: Look }) {
  return (
    <div className={`og-msg og-msg--${look}`}>
      <Pictures page={page} shown={shown} />
      {shown.text || "Etsy's own note goes with the new date."}
    </div>
  );
}

/** The message as the seller sends it on Etsy by hand. */
function sendingOf(page: OrderPage, shown: Shown): Sending {
  const { kind, text, shipBy } = shown;
  if (shipBy) return { part: "ship_by", receipt: page.receipt, to: shipBy.to, note: text };
  if (isFollowUp(kind)) {
    const name = page.follow_up.buyer_first_name ?? "the buyer";
    return { part: "follow_up", receipt: page.receipt, message: kind, words: text, name };
  }
  return { part: "custom", receipt: page.receipt, message: kind, label: "Open on Etsy" };
}

/** Copy & open in Etsy, for when the extension is offline or failed. Pressing it withdraws
 * the approval: the extension mustn't send what the seller is sending by hand. Nothing for a
 * proof on a phone, which waits for the computer. */
function Fallback({
  page,
  shown,
  withdraw,
}: {
  page: OrderPage;
  shown: Shown;
  withdraw?: () => void;
}) {
  const sending = useEtsyHandOff(sendingOf(page, shown), {
    conversation: page.conversation_id,
    step: shown.tag,
  });
  if (sending.handOff.url === null) return null;
  const press = () => {
    sending.press();
    withdraw?.();
  };
  return <EtsyHandOffButton sending={{ ...sending, press }} className="btn-link" />;
}

/** The approval the seller gives with Send, or again with Try again. */
function approval(kind: MessageKind, text: string, to: string | null | undefined) {
  return { kind, text, ...(to && { ship_by_to: to }) };
}

function presence(page: OrderPage): string {
  const seen = page.extension.seen_at;
  return seen
    ? `${EXTENSION} last checked in at ${when(seen)}: it sends once Chrome is open on your computer`
    : `${EXTENSION} hasn't checked in yet: it sends once Chrome is open with the extension`;
}

function ready(shown: Shown): string {
  const pictures = shown.attachments.length > 0 ? ", pictures attached" : "";
  return `${EXTENSION} is online and sends it within a minute${pictures}`;
}

/** The message as the app drafted it: edit it, then send. */
function Draft({ page, shown }: { page: OrderPage; shown: Shown }) {
  const { run, busy, refusal } = useReceiptAction(page.receipt);
  const { review } = useShipByDraft();
  const [editing, setEditing] = useState<string | null>(null);
  const text = (editing ?? shown.text).trim();
  const empty = !text && !shown.shipBy;
  const send = () =>
    void run(() => approveMessage(page.receipt, approval(shown.kind, text, shown.shipBy?.to))).then(
      (why) => {
        if (why) return;
        setEditing(null);
        review(null);
      },
    );
  const online = page.extension.online;
  return (
    <Entry look="draft" shown={shown} time="Draft">
      {editing === null ? (
        <Message page={page} shown={shown} look="draft" />
      ) : (
        <textarea
          className="og-msg og-msg--editing"
          aria-label="Message"
          value={editing}
          onChange={(event) => setEditing(event.target.value)}
        />
      )}
      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          className="btn btn-glass btn-sm"
          disabled={busy || empty}
          onClick={send}
        >
          <PaperPlaneTiltIcon weight="fill" aria-hidden="true" />{" "}
          {shown.shipBy ? "Move date and send" : "Send"}
        </button>
        {editing === null ? (
          <button type="button" className="btn-quiet" onClick={() => setEditing(shown.text)}>
            <PencilSimpleIcon aria-hidden="true" /> Edit
          </button>
        ) : (
          <button type="button" className="btn-quiet" onClick={() => setEditing(null)}>
            Undo changes
          </button>
        )}
        {shown.shipBy && (
          <button type="button" className="btn-quiet" onClick={() => review(null)}>
            Not now
          </button>
        )}
      </div>
      <Line
        tone={online ? null : "offline"}
        icon={
          <span className={`size-[7px] rounded-pill ${online ? "bg-accent-2" : "bg-ink-faint"}`} />
        }
        links={online ? undefined : <Fallback page={page} shown={{ ...shown, text }} />}
      >
        {online ? ready(shown) : presence(page)}
      </Line>
      {refusal && <ErrorText>{refusal}</ErrorText>}
    </Entry>
  );
}

/** Where the seller checks whether a send went: its conversation, or the order when the
 * send would have started one the app hasn't read yet. */
function WhereItWent({ page }: { page: OrderPage }) {
  const conversation = page.conversation_id;
  const known = conversation !== null;
  return (
    <a
      className="btn-link"
      href={known ? etsyConversationUrl(conversation) : etsyOrderUrl(page.receipt)}
      target="_blank"
      rel="noreferrer"
    >
      <ArrowSquareOutIcon aria-hidden="true" />{" "}
      {known ? "Open conversation" : "Open the order on Etsy"}
    </a>
  );
}

/** Why it didn't send, to go mid-sentence: Etsy's and the extension's words end in a stop. */
function clause(error: string | null): string {
  const words = error ?? "the extension couldn't send it";
  return words.endsWith(".") ? words.slice(0, -1) : words;
}

function look(going: OrderOutgoing, online: boolean): Look {
  if (going.state === "approved" && !online) return "offline";
  if (going.state === "sending") return "approved";
  return going.state;
}

/** The approved message on its way: waiting, sending, sent or not sent. */
function Going({ page, going, shown }: { page: OrderPage; going: OrderOutgoing; shown: Shown }) {
  const { run, busy, refusal } = useReceiptAction(page.receipt);
  const shownAs = look(going, page.extension.online);
  const approved = `Approved ${when(going.approved_at)}`;
  const withdraw = () => void run(() => cancelMessage(page.receipt));
  const cancel = (label: string) => (
    <button type="button" className="btn-quiet" disabled={busy} onClick={withdraw}>
      {label}
    </button>
  );
  const again = (
    <button
      type="button"
      className="btn-link"
      disabled={busy}
      onClick={() =>
        void run(() =>
          approveMessage(page.receipt, approval(going.kind, going.text, going.ship_by_to)),
        )
      }
    >
      <ArrowCounterClockwiseIcon aria-hidden="true" /> Try again
    </button>
  );
  const unsent = (why: ReactNode) => (
    <Line
      tone="offline"
      icon={<ClockIcon weight="bold" />}
      links={
        <>
          <Fallback page={page} shown={shown} withdraw={withdraw} />
          {cancel("Cancel")}
        </>
      }
    >
      {approved} · {why}
    </Line>
  );
  const lines: Record<Look, ReactNode> = {
    draft: null,
    approved:
      going.state === "sending" ? (
        <Line icon={<ClockIcon weight="bold" />}>{approved} · sending now</Line>
      ) : (
        <Line icon={<ClockIcon weight="bold" />}>
          {approved} · waiting for Chrome · {cancel("Cancel")}
        </Line>
      ),
    retrying: unsent(
      <>
        Not sent yet: {clause(going.error)}. Trying again at{" "}
        {going.retry_at ? when(going.retry_at) : "the next check"}
      </>,
    ),
    offline: unsent(presence(page)),
    sent: (
      <Line tone="sent" icon={<CheckIcon weight="bold" />}>
        {approved} · Sent {going.sent_at ? when(going.sent_at) : ""}
      </Line>
    ),
    failed: (
      <Line
        tone="failed"
        icon={<WarningCircleIcon weight="bold" />}
        links={
          <>
            {going.maybe_sent && <WhereItWent page={page} />}
            {again}
            {!going.maybe_sent && <Fallback page={page} shown={shown} withdraw={withdraw} />}
            {cancel("Put aside")}
          </>
        }
      >
        {approved} ·{" "}
        {going.maybe_sent
          ? "Couldn't confirm it went: check the conversation"
          : `Not sent: ${clause(going.error)}`}
      </Line>
    ),
  };
  const time = going.state === "sent" && going.sent_at ? when(going.sent_at) : "Not sent yet";
  return (
    <Entry look={shownAs} shown={shown} time={time}>
      <Message page={page} shown={shown} look={shownAs} />
      {lines[shownAs]}
      {refusal && <ErrorText>{refusal}</ErrorText>}
    </Entry>
  );
}

function shipByShown(draft: ShipByDraft): Shown {
  return {
    kind: "ship-by-extended",
    tag: "New ship-by date",
    text: draft.note ?? "",
    attachments: [],
    shipBy: draft,
  };
}

/** The timeline's last entry, when the order has a message to send or one on its way. */
export function Outgoing({ page }: { page: OrderPage }) {
  const { shipBy } = useShipByDraft();
  const going = page.outgoing;
  useEffect(() => {
    // Opened from the list's Review & send, or a swipe: the message, not the page's top.
    if (location.hash === `#${OUTGOING}`) scrollToOutgoing("instant");
  }, []);
  if (going) {
    const moved =
      going.kind === "ship-by-extended" && going.ship_by_to && page.ship_by
        ? {
            from: page.ship_by.moved_from ?? page.ship_by.due,
            to: going.ship_by_to,
            note: going.text,
          }
        : null;
    const shown: Shown = { ...going, shipBy: moved };
    return <Going page={page} going={going} shown={shown} />;
  }
  const draft = shipBy ? shipByShown(shipBy) : page.draft && { ...page.draft, shipBy: null };
  if (!draft) return null;
  // Another message starts unedited: words typed for one must never go as the other.
  return <Draft key={`${draft.kind} ${draft.shipBy?.to ?? ""}`} page={page} shown={draft} />;
}
