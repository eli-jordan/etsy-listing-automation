import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useState } from "react";
import { Shell } from "../_Shell";
import type { ToolId } from "../_order";
import {
  BuyerPanel,
  ConversationTool,
  DesignStage,
  IDENTITY,
  NextStep,
  OrderHead,
  StatePicker,
  Stepper,
  TOOLS,
  ToolBody,
  toolLabel,
  toolReason,
  useOrderPage,
} from "../_tools";

export const meta = {
  title: "Order · B · timeline spine · v3",
  viewport: "laptop",
  description:
    "The order is its timeline: Etsy messages, how each was classified, and every app step, with the next step pinned at the end. Tools open as a dialog.",
};

/** `receipt` and `initialTool` let a harness open another order or a tool; the canvas uses the defaults. */
export default function OrderB({ receipt, initialTool }: { receipt?: string; initialTool?: ToolId } = {}) {
  const page = useOrderPage(receipt);
  const { d } = page;
  const [tool, setTool] = useState<ToolId | null>(initialTool ?? null);
  const [pose, setPose] = useState(IDENTITY);
  const open = (t: ToolId) => (t === "conversation" ? document.getElementById("oxb-feed")?.scrollIntoView({ behavior: "smooth" }) : setTool(t));
  const asks = d.events.filter((e) => e.kind === "buyer");
  return (
    <Shell>
      <StatePicker page={page} />
      <OrderHead d={d} />
      <Stepper d={d} />

      <div className="oxb-grid">
        <section id="oxb-feed" aria-label="Timeline">
          <div className="oxb-feed-head">
            <h2>Timeline</h2>
          </div>
          <ConversationTool d={d} />
          <div className="oxb-now">
            <p className="oxb-now-dot">Now</p>
            <NextStep d={d} onTool={open} />
          </div>
        </section>

        <aside className="oxb-side">
          <div className="oxb-card">
            <DesignStage page={page} onTool={open} pose={pose} />
          </div>
          <div className="oxb-tools" role="toolbar" aria-label="Tools">
            {TOOLS.filter((t) => t.id !== "conversation").map((t) => {
              const reason = toolReason(d, t.id);
              return (
                <button key={t.id} type="button" className="oxb-tool" disabled={reason !== null && t.id !== "design"} title={reason ?? t.hint} onClick={() => setTool(t.id)}>
                  {t.icon}
                  {t.label}
                </button>
              );
            })}
          </div>
          <div className="oxb-card">
            <BuyerPanel d={d} horizontal />
          </div>
        </aside>
      </div>

      {tool && (
        <div className="oxb-modal-root">
          <div className="modal-backdrop" onClick={() => setTool(null)} />
          <div className="oxb-modal" role="dialog" aria-label={toolLabel(tool)}>
            <div className="oxb-modal__head">
              <h2>{toolLabel(tool)}</h2>
              <span className="co-muted co-small">
                #{d.order.receipt} · {d.order.buyer}
              </span>
              <button type="button" className="oxa-close" style={{ marginLeft: "auto" }} aria-label="Close" onClick={() => setTool(null)}>
                <XIcon aria-hidden="true" />
              </button>
            </div>
            <div className={tool === "design" ? "oxb-modal__body" : "oxb-modal__body oxb-modal__body--single"}>
              <ToolBody tool={tool} page={page} pose={pose} setPose={setPose} onDone={() => undefined} />
              {tool === "design" && (
                <div className="oxb-modal__aside oxc-aside">
                  <h3>What {d.buyerFirst} said</h3>
                  {asks.length ? (
                    asks.map((e, i) => (
                      <p key={i} className="ox-tl__msg ox-tl__msg--buyer" style={{ margin: 0 }}>
                        {"text" in e ? e.text : ""}
                      </p>
                    ))
                  ) : (
                    <p className="co-muted co-small" style={{ margin: 0 }}>
                      No messages yet.
                    </p>
                  )}
                  <h3>Order answers</h3>
                  <p className="co-small" style={{ margin: 0 }}>
                    Name on shirt: {d.order.text ?? "none"} · {d.order.variant}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </Shell>
  );
}
