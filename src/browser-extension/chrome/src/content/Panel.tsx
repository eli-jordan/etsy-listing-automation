// The Studio assist panel on an Etsy conversation (interactions, *Etsy extension*; frame
// **Etsy extension**): proof ready, proof inserted, reply captured. It never sends: the seller
// presses Etsy's Send, and the next capture reports what went out.
import { useCallback, useEffect, useState } from "react";
import type { ExtensionOrder } from "../api";
import { insertProof, messageCount, readThread, receiptOnPage, undoInsert, waitFor } from "../etsy/page";
import { SEL } from "../etsy/selectors";
import { ask, type Replies } from "../messages";
import { AppMark } from "../shared";

const CLASSIFIED: Record<string, string> = {
  approval: "Approval",
  changes: "Changes requested",
  question: "Question",
  note: "Note",
};

function toFile({ name, dataUrl }: { name: string; dataUrl: string }): File {
  const [head = "", base64 = ""] = dataUrl.split(",");
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new File([bytes], name, { type: /data:([^;]+)/.exec(head)?.[1] ?? "image/png" });
}

type Inserted = { names: string[]; lines: number };
type Files = { name: string; dataUrl: string }[];

export function Panel({ receipt, docked }: { receipt: number; docked: boolean }) {
  const [shown, setShown] = useState<Replies["order"] | null>(null);
  const [inserted, setInserted] = useState<Inserted | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [capturedAt, setCapturedAt] = useState<number | null>(null);
  const [small, setSmall] = useState(false);
  const [fetched, setFetched] = useState<{ key: string; files: Files }>({ key: "", files: [] });

  const load = useCallback(async () => setShown(await ask({ type: "order", receipt })), [receipt]);

  const capture = useCallback(async () => {
    const messages = readThread(document, new Date()) ?? [];
    const result = await ask({ type: "captured", receipt, messages });
    if (!result.ok) setError(result.error);
    else {
      setCapturedAt(Date.now());
      if (result.report.sent.length) setInserted(null);
    }
    await load();
    return result.ok;
  }, [receipt, load]);

  // Opening the page captures the buyer's latest messages (design.md, *Assist mode*).
  useEffect(() => {
    void waitFor(() => document.querySelector(SEL.messageList)).then(capture);
  }, [capture]);

  // Etsy's page can't load the app's http://localhost images, so they come as data URLs.
  const attachments = shown?.ok ? shown.order.attachments.map((a) => a.url).join(" ") : "";
  const files = fetched.key === attachments ? fetched.files : [];
  useEffect(() => {
    if (!attachments) return;
    void ask({ type: "attachments", receipt }).then((reply) => {
      if (reply.ok) setFetched({ key: attachments, files: reply.files });
      else setError(reply.error);
    });
  }, [receipt, attachments]);

  // After an insert, a new message in the thread is the seller's Send.
  useEffect(() => {
    if (!inserted) return;
    let seen = messageCount(document);
    const timer = setInterval(() => {
      const count = messageCount(document);
      if (count > seen) void capture();
      seen = count;
    }, 2000);
    return () => clearInterval(timer);
  }, [inserted, capture]);

  async function insert(order: ExtensionOrder) {
    setBusy(true);
    setError(null);
    // The seller messages already there must be on record as history first, or the sent
    // proof would be taken for history too and never reach /sent.
    if (!(await capture())) return setBusy(false);
    const kind = order.message?.kind ?? null;
    const text = order.message?.text ?? "";
    await ask({ type: "insertStarted" }); // holds back a reload (extension-updates.md)
    const where = location.pathname;
    const stillHere = () => location.pathname === where && receiptOnPage(document) === receipt;
    const result = await insertProof(document, { files: files.map(toFile), text }, { stillHere });
    await ask({ type: "insertEnded", receipt, kind, ok: result.ok });
    if (result.ok) {
      setInserted({ names: files.map((f) => f.name), lines: text.split("\n").length });
      if (!docked) setSmall(true); // floating, it would sit over the grown reply box
    }
    else setError(result.error);
    setBusy(false);
  }

  function undo() {
    if (inserted) undoInsert(document, inserted.names);
    setInserted(null);
    // What the seller sends next is their own message, not the proof.
    void ask({ type: "insertEnded", receipt, kind: null, ok: true });
  }

  const openApp = (path?: string) => void ask(path ? { type: "openApp", path } : { type: "openApp" });
  if (!shown || (!shown.ok && shown.notCustom)) return null;
  const order = shown.ok ? shown.order : null;

  const captureButton = (
    <button type="button" className="btn-secondary" onClick={() => void capture()} disabled={busy}>
      Capture thread
    </button>
  );

  return (
    <section className={docked ? "sa-panel sa-panel--docked" : "sa-panel"} aria-label="Studio assist">
      <header className="sa-head">
        <AppMark />
        <div className="sa-head__title">Studio assist</div>
        <span className={shown.ok ? "sa-conn" : "sa-conn sa-conn--off"}>
          <span className="sa-dot" aria-hidden="true" />
          {shown.ok ? "Connected" : "Not connected"}
        </span>
        <button type="button" className="sa-iconbtn" aria-label={small ? "Expand panel" : "Minimise panel"} onClick={() => setSmall(!small)}>
          {small ? "+" : "–"}
        </button>
      </header>
      {!small && (
        <div className="sa-body">
          {shown.ok && shown.updated && <div className="sa-note">Updated to the app's latest build.</div>}
          {!order && (
            <>
              <div className="sa-error">{shown.ok ? null : shown.error} The app is at {shown.appUrl}.</div>
              <div className="sa-actions">
                <button type="button" className="btn-secondary" onClick={() => void load()}>
                  Try again
                </button>
              </div>
            </>
          )}
          {order && (
            <div>
              <div className="sa-order__num">Order #{order.receipt}</div>
              <div className="sa-state">{inserted ? "Inserted, waiting for Send" : order.label}</div>
            </div>
          )}
          {error && <div className="sa-error" role="alert">{error}</div>}
          {order && inserted && (
            <>
              <div className="sa-result" role="status">
                <strong>{order.attachments.length ? "Proof attached and text filled." : "Message filled."}</strong>
                Review it, then press Send on Etsy.
              </div>
              <ul className="sa-filled">
                {inserted.names.map((name) => <li key={name}>{name} uploaded</li>)}
                <li>Message filled, {inserted.lines} lines</li>
              </ul>
              <div className="sa-actions">
                <button type="button" className="btn-secondary" onClick={undo} title="Removes the attachments and the text">
                  Undo
                </button>
                {captureButton}
              </div>
            </>
          )}
          {order && !inserted && order.message && (
            <ReadyToInsert order={order} files={files} openApp={openApp}>
              <div className="sa-actions">
                <button type="button" className="btn-primary" disabled={busy || files.length < order.attachments.length} onClick={() => void insert(order)}>
                  {busy ? "Inserting…" : order.attachments.length ? "Insert proof" : "Insert message"}
                </button>
                {captureButton}
              </div>
            </ReadyToInsert>
          )}
          {order && !inserted && !order.message && (
            <Captured order={order} openApp={openApp}>{captureButton}</Captured>
          )}
        </div>
      )}
      {!small && order && (
        <footer className="sa-foot">
          {inserted
            ? "Sending stays with you. The app logs it as sent once it appears in this thread."
            : `${capturedAt ? `Last captured ${new Date(capturedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · ` : ""}nothing is sent until you press Send`}
        </footer>
      )}
    </section>
  );
}

function ReadyToInsert({ order, files, openApp, children }: { order: ExtensionOrder; files: Files; openApp: (path?: string) => void; children: React.ReactNode }) {
  return (
    <>
      {order.attachments.length > 0 && (
        <div>
          <div className="sa-label">
            <span>Attaches {order.attachments.length} images</span>
            <button type="button" className="sa-link" onClick={() => openApp(order.order_url)}>Change in app</button>
          </div>
          <figure className="sa-attach">
            {files.map((file) => (
              <div key={file.name}>
                <img src={file.dataUrl} alt="" />
                <figcaption>{file.name}</figcaption>
              </div>
            ))}
          </figure>
        </div>
      )}
      <div>
        <div className="sa-label">
          <span>Fills the reply</span>
          {order.attachments.length === 0 && (
            <button type="button" className="sa-link" onClick={() => openApp(order.order_url)}>Change in app</button>
          )}
        </div>
        <p className="sa-msg">{order.message?.text}</p>
      </div>
      {children}
    </>
  );
}

function Captured({ order, openApp, children }: { order: ExtensionOrder; openApp: (path?: string) => void; children: React.ReactNode }) {
  const reply = order.state === "reply_captured" ? order.reply : null;
  return (
    <>
      {reply && (
        <>
          <div className="sa-result" role="status">
            <strong>Reply captured · sent to the app</strong>
          </div>
          <div>
            <div className="sa-class">
              <span className="sa-label">The app read it as</span>
              {reply.classification && <span className="tag">{CLASSIFIED[reply.classification] ?? reply.classification}</span>}
            </div>
            <blockquote className="sa-quote">“{reply.text}”</blockquote>
          </div>
        </>
      )}
      <div>
        Next: <strong>{order.next}</strong>
      </div>
      <div className="sa-actions">
        <button type="button" className="btn-primary" onClick={() => openApp(order.order_url)}>
          Open order in app
        </button>
        {children}
      </div>
      {reply && (
        <div className="sa-fix">
          Read it wrong?
          <button type="button" className="btn-ghost" onClick={() => openApp(order.order_url)}>
            Change it on the order page
          </button>
        </div>
      )}
    </>
  );
}
