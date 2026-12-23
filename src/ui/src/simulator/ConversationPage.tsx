// One fake buyer's conversation. The thread, the reply box and the order link copy Etsy's
// markup, so the extension reads and fills them as it does on Etsy
// (src/browser-extension/chrome/src/etsy/fixtures/conversation.html). The "Sending as" switch,
// the buyer's composer and the order's card are the simulator's own.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  getConversation,
  markConversations,
  sendMessage,
  skipDeadline,
  type Conversation,
  type Message,
  type Overview,
  type Sender,
} from "./api";
import { errorMessage } from "../errors";
import { useData } from "../shell/query";
import type { Say } from "./events";
import { dayLabel, shortDate, statusLabel, statusTone, timeLabel } from "./format";
import { onLink } from "./navigation";
import { OrderControlsCard } from "./OrderControls";

interface Props {
  receipt: number;
  overview: Overview | null;
  refresh: () => Promise<unknown>;
  say: Say;
}

const MODE_KEY = "simulator-sending-as";

function savedMode(): Sender {
  try {
    return sessionStorage.getItem(MODE_KEY) === "buyer" ? "buyer" : "seller";
  } catch {
    return "seller";
  }
}

function saveMode(mode: Sender) {
  try {
    sessionStorage.setItem(MODE_KEY, mode);
  } catch {
    // A tab without storage keeps the mode until it reloads.
  }
}

export function ConversationPage({ receipt, overview, refresh, say }: Props) {
  const [mode, setMode] = useState<Sender>(savedMode);
  const pick = (next: Sender) => {
    saveMode(next);
    setMode(next);
  };

  const read = useData({
    queryKey: ["sim-conversation", receipt],
    queryFn: () => getConversation(receipt),
    refetchInterval: 1500,
  });
  const conversation = read.data;
  const missing = read.error ? errorMessage(read.error) : "";
  const load = read.refetch;

  // Opening a conversation reads it, as on Etsy; the hourly check puts the mark back.
  useEffect(() => {
    void markConversations([receipt], false)
      .then(refresh)
      .catch(() => {});
  }, [receipt, refresh]);

  const send = async (sender: Sender, text: string, files: File[]) => {
    await sendMessage(receipt, sender, text, files);
    // The extension captures a conversation when it opens, so a buyer's message reaches the
    // app as it would when the seller opens the conversation on Etsy.
    if (sender === "buyer") location.reload();
    else await Promise.all([load(), refresh()]);
  };

  return (
    <div className="sim-convo">
      <nav className="sim-folders">
        <a className="sim-folder sim-folder--on" href="/messages" onClick={onLink("/messages")}>
          Inbox <span>{overview?.conversations.length ?? ""}</span>
        </a>
        <div className="sim-folders__rule" />
        {overview?.conversations.map((row) => (
          <a
            key={row.receipt}
            href={`/messages/${row.receipt}`}
            onClick={onLink(`/messages/${row.receipt}`)}
            className={row.receipt === receipt ? "sim-mini sim-mini--on" : "sim-mini"}
          >
            <span
              className={row.unread ? "sim-mini__name sim-mini__name--unread" : "sim-mini__name"}
            >
              {row.buyer}
            </span>
            <span className="sim-mini__text">{row.last_message ?? "Order placed"}</span>
          </a>
        ))}
      </nav>
      {missing && !conversation ? (
        <main className="sim-empty">
          <h2>No such conversation</h2>
          <p>{missing}</p>
        </main>
      ) : (
        <>
          <main className="sim-main">
            <div className="sim-main__head">
              <div>
                <div className="sim-main__name">{conversation?.buyer ?? "…"}</div>
                <div className="sim-muted">Order #{receipt}</div>
              </div>
            </div>
            {conversation && <Thread conversation={conversation} />}
            <div className="sim-switch">
              <span className="sim-switch__label">Sending as</span>
              <div className="seg">
                <button
                  type="button"
                  className={mode === "seller" ? "seg-opt seg-opt--on" : "seg-opt"}
                  onClick={() => pick("seller")}
                >
                  Seller
                </button>
                <button
                  type="button"
                  className={mode === "buyer" ? "seg-opt seg-opt--on" : "seg-opt"}
                  onClick={() => pick("buyer")}
                >
                  Buyer · {conversation?.buyer ?? "buyer"}
                </button>
              </div>
              <span className="sim-muted sim-switch__hint">
                {mode === "seller"
                  ? "The extension fills Etsy's reply box; you press Send."
                  : "The page reloads after each message, so the extension captures it as on Etsy."}
              </span>
            </div>
            {/* Etsy's reply box stays in the page while the buyer writes, so the extension
                finds it the moment the page opens. */}
            <ReplyBox
              key={receipt}
              hidden={mode !== "seller"}
              send={(text, files) => send("seller", text, files)}
              say={say}
            />
            {mode === "buyer" && (
              <BuyerBox
                key={receipt}
                buyer={conversation?.buyer ?? "the buyer"}
                send={(text, files) => send("buyer", text, files)}
                say={say}
              />
            )}
          </main>
          {conversation && <Sidebar conversation={conversation} reload={load} say={say} />}
        </>
      )}
    </div>
  );
}

function groupByDay(messages: Message[]): { label: string; messages: Message[] }[] {
  const groups: { label: string; messages: Message[] }[] = [];
  for (const message of messages) {
    const label = dayLabel(message.at);
    const last = groups.at(-1);
    if (last?.label === label) last.messages.push(message);
    else groups.push({ label, messages: [message] });
  }
  return groups;
}

function Thread({ conversation }: { conversation: Conversation }) {
  const end = useRef<HTMLDivElement>(null);
  const count = conversation.messages.length;
  useEffect(() => {
    // Recent Chrome returns a promise from scrollIntoView, which React must not take as a cleanup.
    void end.current?.scrollIntoView({ block: "nearest" });
  }, [count]);
  const initial = conversation.buyer.charAt(0).toUpperCase();
  return (
    <div className="scrolling-message-list sim-thread">
      {conversation.checkout_note && (
        <div className="sim-note">
          Note from {conversation.buyer} at checkout: “{conversation.checkout_note}”
        </div>
      )}
      {groupByDay(conversation.messages).flatMap((group) => [
        <div key={`day-${group.label}`} className="sim-date">
          <span className="screen-reader-only">Date:</span>
          <span>{group.label}</span>
        </div>,
        ...group.messages.map((message) =>
          message.sender === "buyer" ? (
            <BuyerRow key={message.id} message={message} initial={initial} />
          ) : (
            <SellerRow key={message.id} message={message} />
          ),
        ),
      ])}
      <div ref={end} />
    </div>
  );
}

/** Etsy turns an address into a link and shows it without its scheme (seen 2026-12-22). */
function linked(text: string): ReactNode[] {
  return text.split(/(https?:\/\/\S+)/).map((part, index) =>
    index % 2 === 1 ? (
      <a key={index} href={part} target="_blank" rel="noreferrer">
        {part.replace(/^https?:\/\//, "")}
      </a>
    ) : (
      part
    ),
  );
}

function BuyerRow({ message, initial }: { message: Message; initial: string }) {
  return (
    <div className="sim-msg sim-msg--buyer">
      <img className="convo-user-avatar-large sim-avatar-img" alt="" src={avatar(initial)} />
      <div className="sim-msg__col">
        <div id={`emoji-reaction-bubble-${message.id}`} className="sim-bubble">
          {message.files.map((file) => (
            <img
              key={file.name}
              className="sim-msg__image"
              data-studio-assist-attachment=""
              src={file.url}
              alt="Image attachment"
            />
          ))}
          {message.text && (
            <>
              <span className="screen-reader-only">Message:</span>
              <div className="sim-bubble__text">{linked(message.text)}</div>
            </>
          )}
        </div>
        <p className="timestamp-color sim-time">{timeLabel(message.at)}</p>
      </div>
    </div>
  );
}

function SellerRow({ message }: { message: Message }) {
  return (
    <div className="sim-msg sim-msg--seller">
      <div className="sim-msg__col">
        <div className="sim-bubble sim-bubble--seller">
          {message.files.length > 0 && (
            <div className="sim-msg__images">
              {message.files.map((file) => (
                <img
                  key={file.name}
                  className="sim-msg__image"
                  src={file.url}
                  alt="Image attachment"
                />
              ))}
            </div>
          )}
          <span className="screen-reader-only">Message:</span>
          <div className="sim-bubble__text">{linked(message.text)}</div>
        </div>
        <p className="timestamp-color sim-time">{timeLabel(message.at)}</p>
      </div>
    </div>
  );
}

/** A plain initial on grey, so the avatar Etsy shows on buyer rows needs no image file. */
function avatar(initial: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36"><rect width="36" height="36" rx="18" fill="#e1e1e1"/><text x="18" y="23" font-family="Arial" font-size="15" font-weight="700" text-anchor="middle" fill="#555">${initial}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** Etsy's reply box: the extension attaches files through the hidden file input and fills
 * the textarea; Send posts both as the seller. `initial` is what Etsy fills it with. */
export function ReplyBox({
  hidden,
  send,
  say,
  initial = "",
}: {
  hidden: boolean;
  send: (text: string, files: File[]) => Promise<void>;
  say: Say;
  initial?: string;
}) {
  const [text, setText] = useState(initial);
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const attach = (event: React.ChangeEvent<HTMLInputElement>) => {
    const added = [...(event.target.files ?? [])];
    event.target.value = "";
    setFiles((now) => [...now, ...added]);
  };

  const submit = async () => {
    if (sending || (!text.trim() && files.length === 0)) return;
    setSending(true);
    try {
      await send(text, files);
      setText("");
      setFiles([]);
    } catch (error) {
      say({ text: errorMessage(error), error: true });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="compose sim-compose" hidden={hidden}>
      {files.length > 0 && (
        <ul className="attachments sim-chips">
          {files.map((file, index) => (
            <li key={`${file.name}-${index}`} className="sim-chip">
              <Thumb file={file} />
              <span className="sim-chip__name">{file.name}</span>
              <button
                type="button"
                className="sim-chip__x"
                aria-label={`Remove ${file.name}`}
                onClick={() => setFiles((now) => now.filter((_, i) => i !== index))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        id="message-simulator"
        name="message"
        className="sim-textarea"
        placeholder="Type your reply"
        value={text}
        rows={text ? 5 : 2}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="sim-toolbar-row">
        <div className="sim-toolbar-row__left">
          <div>
            <button
              type="button"
              className="sim-icon-btn"
              title="Upload image"
              onClick={() => input.current?.click()}
            >
              ▣
            </button>
            <input
              ref={input}
              type="file"
              accept="image/*,application/pdf"
              className="sim-hidden"
              onChange={attach}
            />
          </div>
          <button type="button" className="sim-icon-btn" title="Quick replies">
            ⚡
          </button>
          <div className="create-custom-order-divider sim-divider">
            <div>
              <button
                type="button"
                className="sim-etsy-btn"
                onClick={() => say({ text: "Etsy would open its custom order form here." })}
              >
                Create custom order
              </button>
            </div>
          </div>
        </div>
        <div className="sim-toolbar-row__right">
          <button
            type="button"
            className="sim-send"
            onClick={() => void submit()}
            disabled={sending}
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}

function Thumb({ file }: { file: File }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <img className="sim-chip__thumb" src={url} alt="" />;
}

const SUGGESTIONS = [
  "Perfect, please print it!",
  "Could you make the background blue instead?",
  "How long does shipping take?",
];

/** The simulator's own composer, kept apart from Etsy's markup: its file input takes
 * extensions, not "image/*", so the extension never mistakes it for Etsy's. */
function BuyerBox({
  buyer,
  send,
  say,
}: {
  buyer: string;
  send: (text: string, files: File[]) => Promise<void>;
  say: Say;
}) {
  const [text, setText] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const first = buyer.split(" ")[0];

  const submit = async () => {
    if (sending || (!text.trim() && photos.length === 0)) return;
    setSending(true);
    try {
      await send(text, photos);
      setText("");
      setPhotos([]);
    } catch (error) {
      say({ text: errorMessage(error), error: true });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="sim-buyerbox">
      <div className="sim-quick">
        <span className="sim-muted">Try:</span>
        {SUGGESTIONS.map((s) => (
          <button type="button" key={s} className="sim-pill" onClick={() => setText(s)}>
            {s}
          </button>
        ))}
      </div>
      {photos.length > 0 && (
        <div className="sim-quick">
          {photos.map((photo, index) => (
            <span key={`${photo.name}-${index}`} className="sim-attached">
              <Thumb file={photo} />
              {photo.name}
              <button
                type="button"
                className="sim-chip__x"
                aria-label={`Remove photo ${photo.name}`}
                onClick={() => setPhotos((now) => now.filter((_, i) => i !== index))}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <textarea
        className="input sim-buyer-input"
        placeholder={`Write as ${buyer}…`}
        value={text}
        rows={2}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="sim-buyerbox__bar">
        <button
          type="button"
          className="btn btn-ghost sim-btn-sm"
          onClick={() => input.current?.click()}
        >
          Add photo
        </button>
        <input
          ref={input}
          type="file"
          accept=".jpg,.jpeg,.png,.webp"
          className="sim-hidden"
          onChange={(event) => {
            const added = [...(event.target.files ?? [])];
            event.target.value = "";
            setPhotos((now) => [...now, ...added]);
          }}
        />
        <button
          type="button"
          className="btn btn-primary sim-btn-sm"
          onClick={() => void submit()}
          disabled={sending}
        >
          Send as {first}
        </button>
      </div>
    </div>
  );
}

function Sidebar({
  conversation,
  reload,
  say,
}: {
  conversation: Conversation;
  reload: () => Promise<unknown>;
  say: Say;
}) {
  const order = conversation.order;
  const ordered = shortDate(conversation.created_at);
  const skip = async () => {
    try {
      const skipped = await skipDeadline(conversation.receipt);
      const what = skipped.deadline === "reminder" ? "the reminder" : "print anyway";
      say({
        text: skipped.ran
          ? `Skipped to ${what}; the deadlines job ran.`
          : `Moved ${what} to now; the deadlines job didn't run.`,
      });
      await reload();
    } catch (error) {
      say({ text: errorMessage(error), error: true });
    }
  };
  const next = order?.reminder ?? order?.print_anyway;
  const written = conversation.messages.length > 0 || Boolean(conversation.checkout_note);
  return (
    <aside className="sim-side">
      {/* Etsy's order link, which the extension reads the receipt from: none while no one has
          written, as Etsy has no conversation page for the order then. */}
      <div className={written ? "buyer-info sim-card" : "sim-card"}>
        <div className="sim-buyer">
          <span className="sim-avatar sim-avatar--lg" aria-hidden="true">
            {conversation.buyer.charAt(0).toUpperCase()}
          </span>
          <div>
            <p className="sim-buyer__name">{conversation.buyer}</p>
            <div className="sim-muted">{conversation.place}</div>
          </div>
        </div>
        <a
          className="sim-order-link"
          href={`/your/orders/sold?order_id=${conversation.receipt}`}
          onClick={onLink(`/your/orders/sold?order_id=${conversation.receipt}`)}
        >
          Ordered {ordered} #{conversation.receipt}
        </a>
      </div>
      {order && (
        <section
          className="sim-card sim-card--harness"
          aria-label="Simulator controls for this custom order"
        >
          <header className="sim-card__head">Simulator · custom order</header>
          <div className="sim-status">
            <span className={`sim-dot sim-dot--${statusTone(order.status)}`} />
            {statusLabel(order.status)}
            <code className="sim-muted">{order.status}</code>
          </div>
          <button
            type="button"
            className="btn btn-secondary sim-btn-sm"
            onClick={() => void skip()}
            disabled={!next}
          >
            Skip to next deadline
          </button>
          <p className="sim-muted sim-card__hint">
            {next
              ? `Next deadline: ${new Date(next).toLocaleString("en-GB")}`
              : "No reply deadline running."}
          </p>
        </section>
      )}
      <OrderControlsCard receipt={conversation.receipt} say={say} />
      <a
        className="btn btn-ghost sim-btn-sm"
        href={`/orders/${conversation.receipt}`}
        target="_blank"
        rel="noreferrer"
      >
        Open order in the test app
      </a>
    </aside>
  );
}
