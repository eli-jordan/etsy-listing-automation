// Shared wireframe pieces for the buyer simulator. Solid boxes = the fake Etsy page the extension
// reads; dashed boxes = simulator-only controls the extension never touches.
import type { ReactNode } from "react";
import { CONVOS, ORDER, SIM } from "./_fixtures";
import "./_wf.css";

export const go = (frame: string) => `buyer-simulator/${frame}`;

export function Page({ path, children }: { path: string; children: ReactNode }) {
  return (
    <div className="wf">
      <div className="wf-browser">
        <span className="wf-mute">← → ⟳</span>
        <div className="wf-url">{SIM.appUrl}{path}</div>
        <span className="wf-ext" title="Studio assist (your real extension)">SA</span>
      </div>
      <HarnessBar />
      {children}
    </div>
  );
}

function HarnessBar() {
  return (
    <div className="wf-harness-bar">
      <span className="wf-harness-bar__label">TEST SIMULATOR</span>
      <span className="wf-small">
        Test app <span className="wf-link">{SIM.appUrl}</span> · <code>{SIM.workspace}</code>{" "}
        <span className="wf-mute">(live copy, {SIM.copiedOn}) · fake Etsy + Printify</span>
      </span>
      <span className="wf-spacer" />
      <button type="button" className="wf-btn" data-goto={go("buy")}>New buyer purchase</button>
      <button type="button" className="wf-btn" data-goto={go("inbox")}>Run hourly check now</button>
    </div>
  );
}

export function Nav({ active }: { active?: string }) {
  return (
    <nav className="wf-nav">
      <div className="wf-nav__title">Messages</div>
      {["Inbox", "Unread", "Sent", "Archived"].map((f) => (
        <div key={f} className={f === "Inbox" ? "wf-folder wf-folder--on" : "wf-folder"}>
          {f} {f === "Inbox" ? CONVOS.length : f === "Unread" ? CONVOS.filter((c) => c.unread).length : ""}
        </div>
      ))}
      {active && (
        <>
          <div style={{ borderTop: "1px solid var(--line)", margin: "8px 0" }} />
          {CONVOS.map((c) => (
            <div
              key={c.id}
              className={c.id === active ? "wf-folder wf-folder--on" : c.unread ? "wf-folder wf-row--unread" : "wf-folder"}
              data-goto={go(c.id === "maya" ? "seller" : "inbox")}
            >
              {c.buyer}
              <div className="wf-excerpt wf-mute wf-small" style={{ fontWeight: 400 }}>{c.excerpt}</div>
            </div>
          ))}
        </>
      )}
    </nav>
  );
}

type Msg = { from: "buyer" | "seller"; text: string; time: string; images?: string[]; fresh?: boolean };

export const MAYA_THREAD: Msg[] = [
  { from: "buyer", text: "Hi! Just ordered the pet portrait tee. This is Biscuit 🐶", time: "Dec 3 · 4:02 PM", images: ["buyer photo"] },
  { from: "seller", text: "Here's your first proof! Reply to approve it, or tell me what to change. You have 2 free revisions.", time: "Dec 4 · 9:30 AM", images: ["proof 1 design", "proof 1 mockup"] },
  { from: "buyer", text: "Love it! Could the bandana be blue instead of red?", time: "Dec 4 · 10:41 AM" },
];

export function Thread({ messages }: { messages: Msg[] }) {
  return (
    <div className="wf-thread">
      {messages.map((m, i) => (
        <div key={i} className={`wf-msg wf-msg--${m.from}${m.fresh ? " wf-msg--new" : ""}`}>
          {m.from === "buyer" && <span className="wf-avatar">M</span>}
          <div>
            {m.images && (
              <div className="wf-images">
                {m.images.map((k) => (
                  <div key={k} className="wf-box" style={{ width: 90, height: 90 }}>{k}</div>
                ))}
              </div>
            )}
            <div className="wf-bubble">{m.text}</div>
            <div className="wf-time">{m.time}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function ConvoHead() {
  return (
    <div className="wf-main__head">
      <span className="wf-avatar">M</span>
      <div>
        <div className="wf-name">Maya R.</div>
        <div className="wf-mute wf-small">Order #{ORDER.receipt}</div>
      </div>
    </div>
  );
}

export function Switch({ as }: { as: "seller" | "buyer" }) {
  return (
    <div className="wf-switch wf-harness">
      <span className="wf-small"><b>Sending as</b></span>
      <span className="wf-seg">
        <span className={as === "seller" ? "is-on" : ""} data-goto={go("seller")}>Seller</span>
        <span className={as === "buyer" ? "is-on" : ""} data-goto={go("buyer")}>Buyer · Maya R.</span>
      </span>
      <span className="wf-mute wf-small">
        {as === "seller"
          ? "Etsy's reply box below - the extension fills it, you press Send."
          : "Adds a buyer message to the thread, marked unread. The extension picks it up like on Etsy."}
      </span>
    </div>
  );
}

export function Sidebar({ status, deadline }: { status: string; deadline: string }) {
  return (
    <aside className="wf-side">
      <div className="wf-card">
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span className="wf-avatar">M</span>
          <div>
            <b>Maya R.</b>
            <div className="wf-mute wf-small">Leeds, United Kingdom</div>
          </div>
        </div>
        <div className="wf-small">
          Ordered Dec 3 · <span className="wf-link" data-goto={go("orders-handoff")}>#{ORDER.receipt}</span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <div className="wf-box" style={{ width: 52, height: 52, flex: "none" }}>listing</div>
          <div className="wf-small">
            {ORDER.listing}
            <div className="wf-mute">{ORDER.variant}</div>
          </div>
        </div>
        <div className="wf-small wf-mute">
          {ORDER.answers.map(([q, a]) => `${q}: ${a}`).join(" · ")}
        </div>
      </div>
      <div className="wf-sim-card wf-harness">
        <b className="wf-small">Simulator · this order</b>
        <div className="wf-small">
          Status <span className="wf-tag">{status}</span>
        </div>
        <div className="wf-small wf-mute">Next deadline: {deadline}</div>
        <button type="button" className="wf-btn">Skip to next deadline</button>
        <button type="button" className="wf-btn">Open order in test app ↗</button>
      </div>
    </aside>
  );
}
