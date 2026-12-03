import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { useState } from "react";
import { Shell } from "../_Shell";
import type { ToolId } from "../_order";
import {
  BuyerPanel,
  ConversationTool,
  DesignStage,
  DesignTool,
  EtsyTool,
  IDENTITY,
  MockupTool,
  NextStep,
  OrderHead,
  PrintifyTool,
  StatePicker,
  Stepper,
  TOOLS,
  Timeline,
  toolReason,
  useOrderPage,
} from "../_tools";

export const meta = {
  title: "Order · C · tool tabs · v3",
  viewport: "laptop",
  description:
    "Same header, stepper and next-step bar in every status; the body is tabs, one per tool, and the status picks which tab opens first.",
};

type Tab = ToolId | "overview";

/** `receipt` and `initialTool` let a harness open another order or a tool; the canvas uses the defaults. */
export default function OrderC({ receipt, initialTool }: { receipt?: string; initialTool?: ToolId } = {}) {
  const page = useOrderPage(receipt);
  const { d } = page;
  const [tab, setTab] = useState<Tab>(initialTool ?? d.defaultTool);
  const [pose, setPose] = useState(IDENTITY);
  const [shownFor, setShownFor] = useState(d.order.receipt);
  if (shownFor !== d.order.receipt) {
    setShownFor(d.order.receipt);
    setTab(d.defaultTool);
  }
  const replies = d.events.filter((e) => e.kind === "buyer").length;
  const last = d.events.slice(-3);
  return (
    <Shell>
      <StatePicker page={page} />
      <OrderHead d={d} />
      <div className="oxc-bar">
        <Stepper d={d} compact />
      </div>
      <NextStep d={d} onTool={setTab} inline />

      <div className="oxc-tabs" role="tablist" aria-label="Order tools">
        <button type="button" role="tab" aria-selected={tab === "overview"} className={tab === "overview" ? "oxc-tab oxc-tab--on" : "oxc-tab"} onClick={() => setTab("overview")}>
          <SquaresFourIcon aria-hidden="true" />
          Overview
        </button>
        {TOOLS.map((t) => {
          const reason = toolReason(d, t.id);
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              title={reason ?? t.hint}
              disabled={reason !== null && t.id !== "design" && t.id !== "conversation"}
              className={tab === t.id ? "oxc-tab oxc-tab--on" : "oxc-tab"}
              onClick={() => setTab(t.id)}
            >
              {t.icon}
              {t.label}
              {t.id === "conversation" && replies > 0 && <span className="tab-badge tab-badge--block">{replies}</span>}
            </button>
          );
        })}
      </div>

      {tab === "overview" && (
        <div className="oxc-overview">
          <BuyerPanel d={d} />
          <div>
            <DesignStage page={page} onTool={setTab} pose={pose} />
            <div className="oxc-latest">
              <Timeline d={d} days={[...new Set(last.map((e) => e.day))]} events={last} />
            </div>
          </div>
        </div>
      )}
      {tab === "design" && (
        <div className="oxc-pane">
          <DesignTool page={page} />
          <div className="oxc-aside">
            <h3>Result</h3>
            <DesignStage page={page} pose={pose} />
          </div>
        </div>
      )}
      {tab === "mockup" && (
        <div className="oxc-pane oxc-pane--wide">
          <MockupTool page={page} pose={pose} setPose={setPose} />
        </div>
      )}
      {tab === "conversation" && (
        <div className="oxc-pane oxc-pane--wide">
          <ConversationTool d={d} />
        </div>
      )}
      {tab === "etsy" && (
        <div className="oxc-pane">
          <EtsyTool page={page} pose={pose} />
          <div className="oxc-aside">
            <h3>Last from {d.buyerFirst}</h3>
            {(() => {
              const b = [...d.events].reverse().find((e) => e.kind === "buyer");
              return b && "text" in b ? <p className="ox-tl__msg ox-tl__msg--buyer" style={{ margin: 0 }}>{b.text}</p> : <p className="co-muted co-small" style={{ margin: 0 }}>Nothing yet.</p>;
            })()}
          </div>
        </div>
      )}
      {tab === "printify" && (
        <div className="oxc-pane oxc-pane--wide">
          <PrintifyTool page={page} />
        </div>
      )}
    </Shell>
  );
}
