import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useState } from "react";
import { Shell } from "../_Shell";
import { CLASS_LABEL, type ToolId } from "../_order";
import {
  BuyerPanel,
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
  title: "Order · A · summary + tool drawers · v3",
  viewport: "laptop",
  description:
    "One summary layout for every status: design and mockup on the left, the next step and buyer on the right. Tools slide in from the right as drawers.",
};

const TONE = { changes: "accent", approval: "ok", question: "warn", note: "neutral" } as const;

/** `receipt` and `initialTool` let a harness open another order or a tool; the canvas uses the defaults. */
export default function OrderA({ receipt, initialTool }: { receipt?: string; initialTool?: ToolId } = {}) {
  const page = useOrderPage(receipt);
  const { d } = page;
  const [tool, setTool] = useState<ToolId | null>(initialTool ?? null);
  const [pose, setPose] = useState(IDENTITY);
  const recent = d.events.slice(-3).reverse();
  return (
    <Shell>
      <div className="oxa-page">
        <StatePicker page={page} />
        <OrderHead d={d} />
        <Stepper d={d} />

        <div className="oxa-toolbar" role="toolbar" aria-label="Tools">
          {TOOLS.map((t) => {
            const reason = toolReason(d, t.id);
            const off = reason !== null && t.id !== "design" && t.id !== "conversation";
            return (
              <button
                key={t.id}
                type="button"
                className={tool === t.id ? "oxa-toolbtn oxa-toolbtn--on" : "oxa-toolbtn"}
                disabled={off}
                title={reason ?? t.hint}
                onClick={() => setTool(t.id)}
              >
                {t.icon}
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="oxa-grid">
          <section className="oxa-panel" aria-label="Design">
            <div className="oxa-panel__head">
              <h2 className="oxa-panel__title">{page.current ? "Design and mockup" : "Buyer's photo"}</h2>
            </div>
            <DesignStage page={page} onTool={setTool} pose={pose} />
          </section>

          <div className="oxa-side">
            <NextStep d={d} onTool={setTool} />
            <section className="oxa-panel">
              <div className="oxa-panel__head">
                <h2 className="oxa-panel__title">From the buyer</h2>
              </div>
              <BuyerPanel d={d} horizontal />
            </section>
            <section className="oxa-panel">
              <div className="oxa-panel__head">
                <h2 className="oxa-panel__title">Latest</h2>
                <button type="button" className="ox-link" onClick={() => setTool("conversation")}>
                  Full timeline
                </button>
              </div>
              <ul className="oxa-activity">
                {recent.map((e, i) => (
                  <li key={i}>
                    <time className="co-num">{e.time}</time>
                    <span>
                      {e.kind === "buyer" ? <strong>{d.buyerFirst}: </strong> : e.kind === "seller" ? <strong>You: </strong> : null}
                      {"text" in e ? (e.text.length > 80 ? e.text.slice(0, 78) + "…" : e.text) : e.title}
                      {e.kind === "buyer" && e.classified && (
                        <>
                          <br />
                          <span className={`ox-chip ox-chip--${TONE[e.classified]}`}>{CLASS_LABEL[e.classified]}</span>
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>

        {tool && (
          <>
            <div className="oxa-scrim" onClick={() => setTool(null)} />
            <aside className="oxa-drawer" aria-label={toolLabel(tool)}>
              <div className="oxa-drawer__head">
                <h2 className="oxa-drawer__title">{toolLabel(tool)}</h2>
                <div className="oxa-drawer__tabs" role="tablist" aria-label="Switch tool">
                  {TOOLS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={tool === t.id}
                      aria-label={t.label}
                      title={t.label}
                      className={tool === t.id ? "oxa-drawer__tab oxa-drawer__tab--on" : "oxa-drawer__tab"}
                      onClick={() => setTool(t.id)}
                    >
                      {t.icon}
                    </button>
                  ))}
                </div>
                <button type="button" className="oxa-close" aria-label="Close" onClick={() => setTool(null)}>
                  <XIcon aria-hidden="true" />
                </button>
              </div>
              <div className="oxa-drawer__body">
                <ToolBody tool={tool} page={page} pose={pose} setPose={setPose} />
              </div>
            </aside>
          </>
        )}
      </div>
    </Shell>
  );
}
