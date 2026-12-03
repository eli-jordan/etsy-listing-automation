import "../../../src/phone/index.css";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useState } from "react";
import { Shell } from "./_Shell";
import { STAGES, STAGE_OF, type Detail, type ToolId } from "./_order";
import { StateTag } from "./_parts";
import { BuyerPanel, DesignStage, DesignTool, MockupTool, StatePicker, TimelinePanel, toolLabel, useOrderPage, type OrderPage } from "./_tools";
import "./_phone.css";

export const meta = {
  title: "Order · phone",
  viewport: "mobile",
  description:
    "The order page on a phone. Upright: one column with the design, then the Next card and the timeline, then the buyer. On its side: two columns like the desktop. Tools open as full-screen sheets.",
};

/** A phone held on its side: the app's landscape query without the pointer test. */
const isLandscape = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(orientation: landscape) and (max-height: 500px)").matches;

/** `receipt`/`initialTool` let a harness open another order or a tool; the prototype uses the defaults. */
export default function OrderPhone({ receipt, initialTool }: { receipt?: string; initialTool?: ToolId } = {}) {
  const page = useOrderPage(receipt);
  const [tool, setTool] = useState<ToolId | null>(initialTool ?? null);
  const [landscape] = useState(isLandscape);
  const { d } = page;
  return (
    <Shell active="orders" phone>
      <div className={landscape ? "oxp oxp--land" : "oxp"}>
        <StatePicker page={page} />
        <PhoneHead d={d} />
        <PhoneSteps d={d} />
        {landscape ? (
          <div className="oxp-cols">
            <div className="oxp-col">
              <DesignStage page={page} onTool={setTool} />
              <div className="oxp-buyer">
                <BuyerPanel d={d} />
              </div>
            </div>
            <TimelinePanel page={page} onTool={setTool} phone />
          </div>
        ) : (
          <>
            <DesignStage page={page} onTool={setTool} />
            <TimelinePanel page={page} onTool={setTool} phone />
            <div className="oxp-buyer">
              <BuyerPanel d={d} />
            </div>
          </>
        )}
        {tool && <ToolSheet tool={tool} page={page} onClose={() => setTool(null)} />}
      </div>
    </Shell>
  );
}

function PhoneHead({ d }: { d: Detail }) {
  const o = d.order;
  return (
    <div className="oxp-head">
      <button type="button" className="oxp-back" data-route="custom-orders/orders" aria-label="Back to Custom orders">
        <ArrowLeftIcon aria-hidden="true" />
        Custom orders
      </button>
      <div className="oxp-head__title">
        <h1 className="co-num">#{o.receipt}</h1>
        <StateTag state={o.state} />
      </div>
      <span className="oxp-head__meta">
        {o.buyer} · {o.variant} · ship by {o.shipBy}
      </span>
    </div>
  );
}

/** The five stages as a bar of dots with the current one named: the desktop stepper's labels
 * don't fit a phone's width. */
function PhoneSteps({ d }: { d: Detail }) {
  const at = STAGE_OF[d.order.state];
  const warn = d.order.state === "needs_photo" || d.order.state === "blocked";
  const done = d.order.state === "shipped";
  return (
    <div className="oxp-steps" aria-label={`Step ${at + 1} of ${STAGES.length}: ${STAGES[at]}`}>
      <ol>
        {STAGES.map((s, i) => (
          <li
            key={s}
            className={i < at || (done && i === at) ? "is-done" : i === at ? (warn ? "is-warn" : "is-now") : undefined}
            title={s}
          />
        ))}
      </ol>
      <span>
        Step {at + 1} of {STAGES.length} · <strong>{STAGES[at]}</strong>
      </span>
    </div>
  );
}

/** A tool on a phone: a full-screen sheet with a close button and Done, the page behind it. */
function ToolSheet({ tool, page, onClose }: { tool: ToolId; page: OrderPage; onClose: () => void }) {
  return (
    <div className="oxp-sheet" role="dialog" aria-label={toolLabel(tool)}>
      <div className="oxp-sheet__head">
        <button type="button" className="oxp-sheet__close" aria-label="Close" onClick={onClose}>
          <XIcon aria-hidden="true" />
        </button>
        <h2>{toolLabel(tool)}</h2>
        <span className="co-muted co-small co-num">#{page.d.order.receipt}</span>
        <button type="button" className="btn btn-secondary btn-sm oxp-sheet__done" onClick={onClose}>
          Done
        </button>
      </div>
      <div className="oxp-sheet__body">{tool === "design" ? <DesignTool page={page} /> : <MockupTool page={page} />}</div>
    </div>
  );
}
