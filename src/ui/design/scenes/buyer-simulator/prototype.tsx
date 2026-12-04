// The buyer simulator as one clickable frame. Everything runs on local state: a purchase makes a
// conversation, Send appends messages, and the "test app" side (design runs, classify, deadlines)
// is faked with short timers so the whole post-purchase loop can be walked by hand.
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretUpIcon } from "@phosphor-icons/react/dist/csr/CaretUp";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { FastForwardIcon } from "@phosphor-icons/react/dist/csr/FastForward";
import { FlaskIcon } from "@phosphor-icons/react/dist/csr/Flask";
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { LightningIcon } from "@phosphor-icons/react/dist/csr/Lightning";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { PaperclipIcon } from "@phosphor-icons/react/dist/csr/Paperclip";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { ShoppingBagIcon } from "@phosphor-icons/react/dist/csr/ShoppingBag";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useRef, useState } from "react";
import "../chrome-extension/_page.css";
import "../chrome-extension/_b.css";
import { ProofMockup } from "../custom-orders/_parts";
import { AppMark } from "../etsy-extension/_parts";
import { LISTINGS, SEED, type Listing, type Msg, type SimConvo, type Status } from "./_proto-fixtures";
import "./_proto.css";

export const meta = {
  title: "Buyer simulator · prototype",
  viewport: "laptop",
  description: "Clickable hi-fi prototype: buy as a fake buyer, then play seller and buyer in one Etsy-shaped conversation with the extension's tray.",
};

type Screen = { kind: "inbox" } | { kind: "buy" } | { kind: "convo"; id: string } | { kind: "handoff"; id: string };
type Mode = "seller" | "buyer";

const APP = "localhost:8100";
const now = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const STATUS_LABEL: Record<Status, string> = {
  photo_check: "Checking photo",
  needs_photo: "Needs a photo",
  generating: "Generating",
  awaiting_review: "Pick a proof",
  proof_ready: "Proof ready",
  proof_sent: "Proof sent",
  reading: "Reading reply",
  question: "Buyer asked a question",
  changes_requested: "Making revision",
  reminder_ready: "Reminder ready",
  reminder_sent: "Reminder sent",
  approved: "Approved",
  on_hold_in_printify: "On hold in Printify",
};

function proofText(c: SimConvo) {
  const first = c.buyer.split(" ")[0];
  const left = 2 - c.revision;
  return c.revision === 0
    ? `Hi ${first}, here is the proof for ${c.pet}'s ${c.listing.title} (${c.colour}, size ${c.size}). The first image is the design, the second shows it on your shirt.\n\nIf you'd like anything changed, just reply here. You have 2 free revisions. If it looks right, reply "approved" and it goes to print.`
    : `Hi ${first}, here's revision ${c.revision} with your changes. ${left > 0 ? `You have ${left} free revision${left === 1 ? "" : "s"} left.` : "That was your last free revision."} Reply "approved" and it goes to print.`;
}
const reminderText = (c: SimConvo) =>
  `Hi ${c.buyer.split(" ")[0]}, just checking you saw the proof for ${c.pet}'s shirt. If I don't hear back in 24 hours I'll print it as shown.`;

/** Classify, faked: what the test app's classify run would read the buyer's message as. */
function readReply(text: string): "approval" | "question" | "changes" | "photo" {
  const t = text.toLowerCase();
  if (/approv|perfect|print it|looks great|love it!?$|go ahead|yes/.test(t)) return "approval";
  if (t.trim().endsWith("?")) return "question";
  return "changes";
}

export default function Frame() {
  const [convos, setConvos] = useState<SimConvo[]>(SEED);
  const [screen, setScreen] = useState<Screen>({ kind: "inbox" });
  const [mode, setMode] = useState<Mode>("seller");
  const [toast, setToast] = useState<string | null>(null);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const later = (ms: number, fn: () => void) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  const patch = (id: string, fn: (c: SimConvo) => SimConvo) => setConvos((cs) => cs.map((c) => (c.id === id ? fn(c) : c)));
  const say = (text: string) => {
    setToast(text);
    later(3200, () => setToast(null));
  };

  /** The test app's design runs: photo check, then candidates, then the seller picks one. */
  const runDesign = (id: string, startAt: Status) => {
    patch(id, (c) => ({ ...c, status: startAt }));
    if (startAt === "photo_check") later(1600, () => patch(id, (c) => (c.hasPhoto ? { ...c, status: "generating" } : { ...c, status: "needs_photo" })));
    later(startAt === "photo_check" ? 3400 : 1800, () => patch(id, (c) => (c.status === "generating" || c.status === "changes_requested" ? { ...c, status: "awaiting_review" } : c)));
  };

  const purchase = (p: { buyer: string; place: string; listing: Listing; colour: string; size: string; pet: string; note: string; hasPhoto: boolean }) => {
    const id = `sim-${Date.now()}`;
    const receipt = String(9000000000 + convos.length + 1);
    const first: Msg[] = p.note ? [{ from: "buyer", time: now(), text: p.note, checkout: true }] : [];
    const convo: SimConvo = {
      id,
      receipt,
      buyer: p.buyer,
      initial: p.buyer[0]?.toUpperCase() ?? "B",
      place: p.place,
      listing: p.listing,
      colour: p.colour,
      size: p.size,
      pet: p.pet || "your pet",
      hasPhoto: p.hasPhoto,
      status: "photo_check",
      revision: 0,
      unread: false,
      draft: "",
      inserted: false,
      messages: first,
    };
    setConvos((cs) => [convo, ...cs]);
    setScreen({ kind: "convo", id });
    setMode("seller");
    say(`Fake receipt #${receipt} created. Intake ran, photo check started.`);
    runDesign(id, "photo_check");
  };

  const sellerSend = (c: SimConvo) => {
    const text = c.draft.trim();
    if (!text) return;
    const msg: Msg = { from: "seller", time: now(), text, images: c.inserted && (c.status === "proof_ready") ? ["design", "mockup"] : undefined };
    const next: Status =
      c.status === "proof_ready" && c.inserted ? "proof_sent" : c.status === "reminder_ready" && c.inserted ? "reminder_sent" : c.status === "question" ? "proof_sent" : c.status;
    patch(c.id, (x) => ({ ...x, messages: [...x.messages, msg], draft: "", inserted: false, status: next }));
    if (next !== c.status) say(next === "proof_sent" && c.status === "question" ? "Extension saw the send: question answered." : `Extension saw the send: ${STATUS_LABEL[next].toLowerCase()}.`);
  };

  const buyerSend = (c: SimConvo, text: string, photo: boolean) => {
    const msg: Msg = { from: "buyer", time: now(), text: text.trim() || "(photo)", images: photo ? ["photo"] : undefined };
    patch(c.id, (x) => ({ ...x, messages: [...x.messages, msg], unread: true, hasPhoto: x.hasPhoto || photo }));
    // The extension captures the new bubble, then the test app's classify run reads it.
    later(700, () => {
      patch(c.id, (x) => ({ ...x, unread: false }));
      if (c.status === "needs_photo" && photo) {
        say("Extension captured the photo. A new photo check started.");
        runDesign(c.id, "photo_check");
        return;
      }
      if (!["proof_sent", "reminder_sent", "question"].includes(c.status)) {
        say("Extension captured the message and logged it as a note.");
        return;
      }
      patch(c.id, (x) => ({ ...x, status: "reading" }));
      say("Extension captured 1 buyer message. Classify run started.");
      later(1500, () => {
        const reading = readReply(text);
        if (reading === "approval") {
          patch(c.id, (x) => ({ ...x, status: "approved" }));
          later(1800, () => patch(c.id, (x) => ({ ...x, status: "on_hold_in_printify" })));
        } else if (reading === "question") {
          patch(c.id, (x) => ({ ...x, status: "question" }));
        } else {
          patch(c.id, (x) => ({ ...x, status: "changes_requested", revision: x.revision + 1 }));
          later(1800, () => patch(c.id, (x) => (x.status === "changes_requested" ? { ...x, status: "awaiting_review" } : x)));
        }
      });
    });
  };

  const skipDeadline = (c: SimConvo) => {
    if (c.status === "proof_sent") {
      patch(c.id, (x) => ({ ...x, status: "reminder_ready" }));
      say("Deadlines job ran: no reply in 48 hours, reminder drafted.");
    } else if (c.status === "reminder_sent") {
      patch(c.id, (x) => ({ ...x, status: "approved" }));
      say("Deadlines job ran: still silent, printing anyway.");
      later(1800, () => patch(c.id, (x) => ({ ...x, status: "on_hold_in_printify" })));
    } else {
      say("No deadline is waiting on this order.");
    }
  };

  /** "Pick a proof" happens in the test app; its Send button lands on the orders page hand-off. */
  const pickInApp = (c: SimConvo) => {
    patch(c.id, (x) => ({ ...x, status: "proof_ready" }));
    setScreen({ kind: "handoff", id: c.id });
    setMode("seller");
    later(1800, () => {
      setScreen((s) => (s.kind === "handoff" && s.id === c.id ? { kind: "convo", id: c.id } : s));
      patch(c.id, (x) => ({ ...x, inserted: true, draft: proofText(x) }));
    });
  };

  const hourly = () => {
    const unread = convos.filter((c) => c.unread).length;
    say(unread ? `Hourly check: captured ${unread} unread conversation${unread === 1 ? "" : "s"}, then marked ${unread === 1 ? "it" : "them"} unread again.` : "Hourly check: nothing unread.");
  };

  const open = screen.kind === "convo" || screen.kind === "handoff" ? convos.find((c) => c.id === screen.id) : undefined;
  const path =
    screen.kind === "inbox"
      ? "/simulator/messages"
      : screen.kind === "buy"
        ? "/simulator/purchase"
        : screen.kind === "handoff"
          ? `/simulator/your/orders/sold?order_id=${open?.receipt}#studio-assist=proof`
          : `/simulator/messages/${open?.receipt}`;

  return (
    <div className="ch sim">
      <div className="ch-tabs">
        <div className="ch-tab">
          <span className="ch-favicon" aria-hidden="true" />
          <span className="ch-tab__title">{screen.kind === "buy" ? "New buyer purchase" : open ? `Messages · ${open.buyer}` : "Messages · Simulator"}</span>
          <XIcon size={12} weight="bold" className="ch-tab__close" />
        </div>
        <div className="ch-tab ch-tab--bg">
          <span className="ch-favicon ch-favicon--app" aria-hidden="true" />
          <span className="ch-tab__title">Test app · Orders</span>
        </div>
      </div>
      <div className="ch-bar">
        <button type="button" className="ch-icon sim-plain" onClick={() => setScreen({ kind: "inbox" })} aria-label="Back to inbox"><ArrowLeftIcon size={16} /></button>
        <span className="ch-icon ch-icon--off"><ArrowRightIcon size={16} /></span>
        <span className="ch-icon"><ArrowClockwiseIcon size={16} /></span>
        <div className="ch-omni">
          <span className="sim-omni-host">{APP}<span className="ch-omni__path">{path}</span></span>
        </div>
        <span className="ch-ext ch-ext--active" title="Studio assist, talking to the test app on this tab"><AppMark size={20} /></span>
        <span className="ch-avatar" aria-hidden="true">E</span>
      </div>

      <div className="sim-bar cx-ours">
        <span className="sim-bar__badge"><FlaskIcon size={14} weight="bold" />Test simulator</span>
        <span className="sim-bar__info">
          Test app <a className="cx-link">{APP}</a> · workspace copied from live Dec 4 · fake Etsy and Printify, real design runs
        </span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={hourly}><ClockIcon size={15} />Run hourly check now</button>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setScreen({ kind: "buy" })}><ShoppingBagIcon size={15} weight="bold" />New buyer purchase</button>
      </div>

      <div className="ch-viewport sim-viewport">
        {screen.kind === "buy" ? (
          <BuyForm onCancel={() => setScreen({ kind: "inbox" })} onBuy={purchase} />
        ) : screen.kind === "handoff" && open ? (
          <Handoff c={open} onGo={() => setScreen({ kind: "convo", id: open.id })} />
        ) : (
          <div className="bd">
            <header className="bd-header">
              <div className="bd-header__title">Messages</div>
              <div className="bd-search"><MagnifyingGlassIcon size={16} />Search your messages</div>
            </header>
            <div className={open ? "bd-body" : "bd-body sim-body--inbox"}>
              <nav className="bd-folders">
                <div className="bd-folder bd-folder--active">Inbox <span>{convos.length}</span></div>
                <div className="bd-folder">Unread {convos.some((c) => c.unread) && <span>{convos.filter((c) => c.unread).length}</span>}</div>
                <div className="bd-folder">Sent</div>
                <div className="bd-folder">Archived</div>
                {open && (
                  <>
                    <div className="bd-folders__rule" />
                    {convos.map((c) => (
                      <button
                        type="button"
                        key={c.id}
                        className={c.id === open.id ? "bd-convo bd-convo--active cx-convo sim-plain" : "bd-convo cx-convo sim-plain"}
                        onClick={() => setScreen({ kind: "convo", id: c.id })}
                      >
                        <div className="bd-convo__top">
                          <span className={c.unread ? "bd-convo__name bd-convo__name--unread" : "bd-convo__name"}>{c.buyer}</span>
                          <span className="bd-muted">{c.messages.at(-1)?.time ?? ""}</span>
                        </div>
                        <div className="bd-convo__excerpt">{excerpt(c)}</div>
                      </button>
                    ))}
                  </>
                )}
              </nav>
              {open ? (
                <Conversation
                  c={open}
                  mode={mode}
                  setMode={setMode}
                  setDraft={(d) => patch(open.id, (x) => ({ ...x, draft: d }))}
                  insert={() => patch(open.id, (x) => ({ ...x, inserted: true, draft: x.status === "reminder_ready" ? reminderText(x) : proofText(x) }))}
                  undo={() => patch(open.id, (x) => ({ ...x, inserted: false, draft: "" }))}
                  sellerSend={() => sellerSend(open)}
                  buyerSend={(t, p) => buyerSend(open, t, p)}
                  pickInApp={() => pickInApp(open)}
                  skipDeadline={() => skipDeadline(open)}
                />
              ) : (
                <Inbox convos={convos} open={(id) => setScreen({ kind: "convo", id })} buy={() => setScreen({ kind: "buy" })} />
              )}
            </div>
          </div>
        )}
        {toast && (
          <div className="sim-toast cx-ours" role="status">
            <AppMark size={18} />
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}

const excerpt = (c: SimConvo) => {
  const m = c.messages.at(-1);
  if (!m) return "Order placed, no messages yet";
  return (m.from === "seller" ? "You: " : "") + m.text.split("\n")[0];
};

function Inbox({ convos, open, buy }: { convos: SimConvo[]; open: (id: string) => void; buy: () => void }) {
  if (!convos.length)
    return (
      <main className="bd-main sim-empty cx-ours">
        <ShoppingBagIcon size={32} />
        <h2>No buyers yet</h2>
        <p className="cx-muted">Every conversation starts with a purchase. Pick a custom listing and fill in what the buyer would at checkout.</p>
        <button type="button" className="btn btn-primary" onClick={buy}><PlusIcon size={15} weight="bold" />New buyer purchase</button>
      </main>
    );
  return (
    <main className="bd-main">
      <div className="bd-main__head"><div className="bd-main__name">Inbox</div></div>
      <div className="sim-rows">
        {convos.map((c) => (
          <button type="button" key={c.id} className={c.unread ? "sim-row sim-row--unread sim-plain" : "sim-row sim-plain"} onClick={() => open(c.id)}>
            <span className="bd-avatar" aria-hidden="true">{c.initial}</span>
            <span className="sim-row__name">{c.buyer}</span>
            <span className="sim-row__text">{excerpt(c)}</span>
            <span className="sim-status cx-ours"><span className={`cx-dot cx-dot--${tone(c.status)}`} />{STATUS_LABEL[c.status]}</span>
            <span className="bd-muted">{c.messages.at(-1)?.time ?? "now"}</span>
          </button>
        ))}
      </div>
    </main>
  );
}

function tone(s: Status): "needs" | "waiting" | "done" | "off" {
  if (["proof_ready", "awaiting_review", "question", "reminder_ready"].includes(s)) return "needs";
  if (s === "needs_photo") return "off";
  if (["approved", "on_hold_in_printify"].includes(s)) return "done";
  return "waiting";
}

function Img({ kind, c }: { kind: string; c: SimConvo }) {
  if (kind === "photo") return <div className="sa-design"><img src={c.listing.photo} alt="" /></div>;
  if (kind === "mockup") return <ProofMockup shirt={c.listing.shirt} design={c.listing.designs[Math.min(c.revision, c.listing.designs.length - 1)]} />;
  return <div className="sa-design"><img src={c.listing.designs[Math.min(c.revision, c.listing.designs.length - 1)]} alt="" /></div>;
}

function Conversation(p: {
  c: SimConvo;
  mode: Mode;
  setMode: (m: Mode) => void;
  setDraft: (d: string) => void;
  insert: () => void;
  undo: () => void;
  sellerSend: () => void;
  buyerSend: (text: string, photo: boolean) => void;
  pickInApp: () => void;
  skipDeadline: () => void;
}) {
  const { c } = p;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView({ block: "end" }), [c.messages.length, c.id]);
  return (
    <>
      <main className="bd-main">
        <div className="bd-main__head">
          <div>
            <div className="bd-main__name">{c.buyer}</div>
            <div className="bd-muted">Order #{c.receipt}</div>
          </div>
        </div>
        <div className="bd-thread">
          <div className="bd-day">
            <div className="bd-date">Today</div>
            {c.messages.length === 0 && <div className="bd-date sim-quiet">No messages yet. The order came in without a note.</div>}
            {c.messages.map((m, i) => (
              <div key={i} className={`bd-msg bd-msg--${m.from}`}>
                {m.from === "buyer" && <span className="bd-avatar" aria-hidden="true">{c.initial}</span>}
                <div className="bd-msg__col">
                  {m.images && (
                    <div className="bd-msg__images">
                      {m.images.map((k) => <div key={k} className="bd-msg__image"><Img kind={k} c={c} /></div>)}
                    </div>
                  )}
                  <div className="bd-bubble">{m.text}</div>
                  <div className="bd-time">{m.checkout ? `Note at checkout · ${m.time}` : m.time}</div>
                </div>
              </div>
            ))}
            <div ref={end} />
          </div>
        </div>
        <div className="sim-switch cx-ours">
          <span className="sim-switch__label">Sending as</span>
          <div className="seg">
            <button type="button" className={p.mode === "seller" ? "seg-opt seg-opt--on" : "seg-opt"} onClick={() => p.setMode("seller")}>Seller</button>
            <button type="button" className={p.mode === "buyer" ? "seg-opt seg-opt--on" : "seg-opt"} onClick={() => p.setMode("buyer")}>Buyer · {c.buyer}</button>
          </div>
          <span className="cx-muted">
            {p.mode === "seller" ? "The extension fills Etsy's reply box; you press Send." : "Arrives unread; the extension captures it like on Etsy."}
          </span>
        </div>
        {p.mode === "seller" ? <SellerBox {...p} /> : <BuyerBox c={c} send={p.buyerSend} />}
      </main>
      <aside className="bd-side">
        <div className="bd-buyer">
          <span className="bd-avatar bd-avatar--lg" aria-hidden="true">{c.initial}</span>
          <div>
            <div className="bd-buyer__name">{c.buyer}</div>
            <div className="bd-muted">{c.place}</div>
          </div>
        </div>
        <div className="bd-order">
          <div className="bd-order__head"><span>Ordered today</span><a className="bd-link">#{c.receipt}</a></div>
          <div className="bd-order__item">
            <div className="bd-order__thumb"><ProofMockup shirt={c.listing.shirt} design={c.listing.sample} /></div>
            <div className="bd-order__text">
              <div className="bd-order__title">{c.listing.title}</div>
              <div className="bd-muted"><span className="bd-order__price">{c.listing.price}</span> · {c.colour}, {c.size} · Qty 1</div>
              <div className="bd-muted">Pet's name: {c.pet}</div>
            </div>
          </div>
        </div>
        <section className="sim-card cx-ours" aria-label="Simulator controls for this order">
          <header className="sim-card__head"><FlaskIcon size={14} weight="bold" />Simulator · this order</header>
          <div className="sim-status"><span className={`cx-dot cx-dot--${tone(c.status)}`} />{STATUS_LABEL[c.status]}<code className="cx-muted">{c.status}</code></div>
          {c.status === "awaiting_review" && (
            <button type="button" className="btn btn-primary btn-sm" onClick={p.pickInApp}>Pick a proof in the test app<ArrowSquareOutIcon size={14} /></button>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={p.skipDeadline} disabled={!["proof_sent", "reminder_sent"].includes(c.status)}>
            <FastForwardIcon size={14} />Skip to next deadline
          </button>
          <p className="cx-muted sim-card__hint">
            {c.status === "proof_sent" ? "Next: reminder after 48 hours without a reply." : c.status === "reminder_sent" ? "Next: print anyway after 24 more hours." : "No deadline running."}
          </p>
        </section>
      </aside>
    </>
  );
}

function SellerBox({ c, setDraft, insert, undo, sellerSend }: { c: SimConvo; setDraft: (d: string) => void; insert: () => void; undo: () => void; sellerSend: () => void }) {
  const [open, setOpen] = useState(true);
  const offer = (c.status === "proof_ready" || c.status === "reminder_ready") && !c.inserted;
  const chip = c.inserted ? "In reply" : STATUS_LABEL[c.status];
  return (
    <div className={c.draft ? "bd-compose bd-compose--filled cx-compose" : "bd-compose cx-compose"}>
      {open && <Tray c={c} offer={offer} insert={insert} undo={undo} close={() => setOpen(false)} />}
      {c.inserted && c.status === "proof_ready" && (
        <ul className="bd-chips">
          {["design", "mockup"].map((k) => (
            <li key={k} className="bd-chip">
              <span className="bd-chip__thumb"><Img kind={k} c={c} /></span>
              <span className="bd-chip__name">{k === "design" ? `proof-${c.receipt}.png` : `mockup-${c.colour.toLowerCase().replace(" ", "-")}.jpg`}</span>
              <button type="button" className="bd-chip__x sim-plain" aria-label={`Remove ${k}`} onClick={undo}><XIcon size={12} weight="bold" /></button>
            </li>
          ))}
        </ul>
      )}
      <textarea className="bd-input sim-textarea" placeholder="Type your reply" value={c.draft} onChange={(e) => setDraft(e.target.value)} rows={c.draft ? 4 : 2} />
      <div className="bd-compose__bar">
        <span className="bd-tool"><ImageIcon size={18} /></span>
        <span className="bd-tool"><TagIcon size={18} /></span>
        <span className="bd-tool"><LightningIcon size={18} /></span>
        <span className="cx-divider" aria-hidden="true" />
        <button type="button" className={`xb-chip xb-chip--${tone(c.status) === "needs" ? "needs" : tone(c.status) === "off" ? "off" : "waiting"}`} aria-expanded={open} onClick={() => setOpen(!open)}>
          <AppMark size={18} />
          <span>{chip}</span>
          {open ? <CaretDownIcon size={12} weight="bold" /> : <CaretUpIcon size={12} weight="bold" />}
        </button>
        <button type="button" className="sim-etsy-btn">Create custom order</button>
        <button type="button" className="bd-send" onClick={sellerSend} disabled={!c.draft.trim()}>Send</button>
      </div>
    </div>
  );
}

function Tray({ c, offer, insert, undo, close }: { c: SimConvo; offer: boolean; insert: () => void; undo: () => void; close: () => void }) {
  const first = c.buyer.split(" ")[0];
  const head = (title: string) => (
    <header className="xb-tray__head">
      <span className="xb-tray__title">{title}</span>
      <span className="cx-muted xb-num">#{c.receipt}</span>
      <button type="button" className="cx-iconbtn" aria-label="Close" onClick={close}><CaretDownIcon size={15} weight="bold" /></button>
    </header>
  );
  if (offer && c.status === "proof_ready")
    return (
      <section className="xb-tray xb-tray--plain cx-ours" aria-label="Studio assist">
        {head(c.revision ? `${c.pet}'s revision ${c.revision}, ready to send` : `${c.pet}'s proof, ready to send`)}
        <div className="xb-grid">
          <div className="xb-thumbs">
            <div className="cx-thumb"><Img kind="design" c={c} /></div>
            <div className="cx-thumb"><Img kind="mockup" c={c} /></div>
          </div>
          <p className="xb-msg">{proofText(c)}</p>
          <div className="xb-act">
            <button type="button" className="btn btn-primary" onClick={insert}><PaperclipIcon size={16} weight="bold" />Insert proof</button>
          </div>
        </div>
      </section>
    );
  if (offer && c.status === "reminder_ready")
    return (
      <section className="xb-tray xb-tray--plain cx-ours" aria-label="Studio assist">
        {head(`No reply from ${first} in 48 hours`)}
        <div className="xb-grid xb-grid--reply">
          <p className="xb-msg">{reminderText(c)}</p>
          <div className="xb-act">
            <button type="button" className="btn btn-primary" onClick={insert}><PaperclipIcon size={16} weight="bold" />Insert reminder</button>
          </div>
        </div>
      </section>
    );
  if (c.inserted)
    return (
      <div className="xb-strip xb-strip--ok cx-ours" role="status">
        <CheckCircleIcon size={17} weight="fill" />
        <span><strong>Added below.</strong> Edit freely, then press Send.</span>
        <button type="button" className="cx-link" onClick={undo}>Undo</button>
      </div>
    );
  const strip: Partial<Record<Status, [string, string]>> = {
    photo_check: ["info", `Checking ${first}'s photo in the test app…`],
    generating: ["info", `Making ${c.pet}'s design candidates…`],
    changes_requested: ["info", `${first} asked for changes. Making revision ${c.revision}…`],
    awaiting_review: ["info", "Candidates ready. Pick the proof in the test app."],
    needs_photo: ["off", `The photo check failed. Ask ${first} for a clearer photo.`],
    proof_sent: ["info", `Proof sent and logged. Waiting for ${first}.`],
    reminder_sent: ["info", `Reminder sent. It prints anyway after 24 hours.`],
    reading: ["info", `Reading ${first}'s reply…`],
    question: ["info", `${first} asked a question. Answer it here, then press Send.`],
    approved: ["ok", `${first} approved. Making the print file…`],
    on_hold_in_printify: ["ok", "Print file uploaded. The Printify order is on hold for you to approve."],
  };
  const s = strip[c.status];
  if (!s) return null;
  const busy = ["photo_check", "generating", "changes_requested", "reading", "approved"].includes(c.status);
  return (
    <div className={`xb-strip xb-strip--${s[0]} cx-ours`} role="status">
      {busy ? <span className="xb-spin" aria-hidden="true" /> : s[0] === "ok" ? <CheckCircleIcon size={17} weight="fill" /> : <CheckIcon size={16} weight="bold" />}
      <span>{s[1]}</span>
    </div>
  );
}

function BuyerBox({ c, send }: { c: SimConvo; send: (text: string, photo: boolean) => void }) {
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState(false);
  const go = () => {
    if (!text.trim() && !photo) return;
    send(text, photo);
    setText("");
    setPhoto(false);
  };
  const quick = ["Perfect, please print it!", "Could the bandana be blue instead of red?", "How long does shipping take?"];
  return (
    <div className="sim-buyerbox cx-ours">
      <div className="sim-quick">
        <span className="cx-muted">Try:</span>
        {quick.map((q) => <button type="button" key={q} className="sim-pill" onClick={() => setText(q)}>{q}</button>)}
      </div>
      {photo && (
        <div className="sim-attached">
          <span className="sim-attached__thumb"><img src={c.listing.photo} alt="" /></span>
          {c.pet.toLowerCase().replace(/\s+/g, "-")}-photo.jpg
          <button type="button" className="cx-iconbtn" aria-label="Remove photo" onClick={() => setPhoto(false)}><XIcon size={13} weight="bold" /></button>
        </div>
      )}
      <textarea className="input sim-buyer-input" placeholder={`Write as ${c.buyer}…`} value={text} onChange={(e) => setText(e.target.value)} rows={2} />
      <div className="sim-buyerbox__bar">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPhoto(true)} disabled={photo}><ImageIcon size={15} />Add photo</button>
        <button type="button" className="btn btn-primary btn-sm" onClick={go} disabled={!text.trim() && !photo}>Send as {c.buyer.split(" ")[0]}</button>
      </div>
    </div>
  );
}

function BuyForm({ onCancel, onBuy }: { onCancel: () => void; onBuy: (p: { buyer: string; place: string; listing: Listing; colour: string; size: string; pet: string; note: string; hasPhoto: boolean }) => void }) {
  const [listingId, setListingId] = useState(LISTINGS[0].id);
  const listing = LISTINGS.find((l) => l.id === listingId) ?? LISTINGS[0];
  const [buyer, setBuyer] = useState("Maya R.");
  const [place, setPlace] = useState("Leeds, United Kingdom");
  const [colour, setColour] = useState(listing.colours[0]);
  const [size, setSize] = useState("M");
  const [pet, setPet] = useState(listing.petName);
  const [note, setNote] = useState("It's a birthday present for my sister, she's obsessed with him!");
  const [hasPhoto, setHasPhoto] = useState(true);
  return (
    <div className="sim-page cx-ours">
      <form
        className="sim-form"
        onSubmit={(e) => {
          e.preventDefault();
          onBuy({ buyer: buyer.trim() || "Test buyer", place, listing, colour, size, pet, note, hasPhoto });
        }}
      >
        <button type="button" className="cx-link" onClick={onCancel}><ArrowLeftIcon size={13} weight="bold" />Inbox</button>
        <h1 className="sim-h1">New buyer purchase</h1>
        <p className="cx-muted">Makes a fake Etsy receipt in the test app and runs intake straight away. Nothing is sold or charged on Etsy.</p>

        <fieldset className="card sim-fields">
          <legend>Buyer</legend>
          <div className="field"><label htmlFor="sb-name">Name</label><input id="sb-name" className="input" value={buyer} onChange={(e) => setBuyer(e.target.value)} /></div>
          <div className="field"><label htmlFor="sb-place">Location</label><input id="sb-place" className="input" value={place} onChange={(e) => setPlace(e.target.value)} /></div>
        </fieldset>

        <fieldset className="card sim-fields">
          <legend>What they bought</legend>
          <div className="field sim-span">
            <label htmlFor="sb-listing">Custom listing</label>
            <select id="sb-listing" value={listingId} onChange={(e) => { const l = LISTINGS.find((x) => x.id === e.target.value) ?? LISTINGS[0]; setListingId(l.id); setColour(l.colours[0]); setPet(l.petName); }}>
              {LISTINGS.map((l) => <option key={l.id} value={l.id}>{l.title} · {l.price}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="sb-colour">Colour</label><select id="sb-colour" value={colour} onChange={(e) => setColour(e.target.value)}>{listing.colours.map((x) => <option key={x}>{x}</option>)}</select></div>
          <div className="field"><label htmlFor="sb-size">Size</label><select id="sb-size" value={size} onChange={(e) => setSize(e.target.value)}>{["S", "M", "L", "XL", "2XL"].map((x) => <option key={x}>{x}</option>)}</select></div>
        </fieldset>

        <fieldset className="card sim-fields">
          <legend>Personalisation <span className="cx-muted">· this listing's questions</span></legend>
          <div className="field"><label htmlFor="sb-pet">Pet's name</label><input id="sb-pet" className="input" value={pet} onChange={(e) => setPet(e.target.value)} /></div>
          <div className="field">
            <label>Photo of your pet</label>
            <div className="sim-photo">
              {hasPhoto ? (
                <>
                  <span className="sim-attached__thumb sim-attached__thumb--lg"><img src={listing.photo} alt="" /></span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setHasPhoto(false)}>Remove</button>
                </>
              ) : (
                <>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setHasPhoto(true)}><ImageIcon size={15} />Choose photo</button>
                  <span className="cx-muted">Empty tests the "needs a photo" path.</span>
                </>
              )}
            </div>
          </div>
        </fieldset>

        <fieldset className="card sim-fields">
          <legend>Note to seller <span className="cx-muted">· optional, arrives as the checkout message</span></legend>
          <div className="field sim-span"><label htmlFor="sb-note">Message</label><textarea id="sb-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        </fieldset>

        <div className="sim-actions">
          <button type="submit" className="btn btn-primary"><ShoppingBagIcon size={16} weight="bold" />Place fake order</button>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

function Handoff({ c, onGo }: { c: SimConvo; onGo: () => void }) {
  return (
    <div className="bd">
      <header className="bd-header"><div className="bd-header__title">Orders</div></header>
      <div className="sim-handoff">
        <div className="xb-strip xb-strip--info cx-ours sim-handoff__strip" role="status">
          <span className="xb-spin" aria-hidden="true" />
          <span><strong>Studio assist</strong> · Opening {c.buyer}'s conversation to insert the proof…</span>
          <button type="button" className="cx-link" onClick={onGo}>Go now</button>
        </div>
        <div className="sim-order-row">
          <div className="bd-order__thumb"><ProofMockup shirt={c.listing.shirt} design={c.listing.sample} /></div>
          <div>
            <div className="bd-buyer__name">{c.buyer} · #{c.receipt}</div>
            <div className="bd-order__title">{c.listing.title}</div>
            <div className="bd-muted">{c.colour}, {c.size}</div>
          </div>
          <span className="bd-link">Message buyer</span>
        </div>
      </div>
    </div>
  );
}
