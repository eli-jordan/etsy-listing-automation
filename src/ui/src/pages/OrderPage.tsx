import { useState } from "react";
import { useParams } from "react-router-dom";
import { BuyerPanel } from "./orders/BuyerPanel";
import { DesignStage } from "./orders/DesignStage";
import { NextCard } from "./orders/NextCard";
import { OrderHead, Stepper } from "./orders/OrderHead";
import { TimelinePanel } from "./orders/Timeline";
import { ToolDialog } from "./orders/ToolDialog";
import type { Tool } from "./orders/tools";
import { useOrderPage } from "./orders/useOrderPage";
import "./orders/orders.css";

/** One layout for every status: the design and the buyer on the left; the Next card, then
 * the timeline, on the right. */
function OrderView({ receipt }: { receipt: number }) {
  const { page, error, refusal, act } = useOrderPage(receipt);
  const [tool, setTool] = useState<Tool | null>(null);
  if (error)
    return (
      <p className="app__status" role="alert">
        {error}
      </p>
    );
  if (!page) return null;
  return (
    <div className="ox-page">
      <div className="ox-top">
        <OrderHead page={page} />
        <Stepper page={page} />
      </div>
      <div className="ox-grid">
        <div className="ox-left">
          <DesignStage page={page} act={act} onTool={setTool} />
          <div className="ox-buyer-wrap">
            <BuyerPanel page={page} />
          </div>
        </div>
        <aside className="ox-tl-panel" aria-label="Next step and timeline">
          <NextCard page={page} act={act} refusal={refusal} onTool={setTool} />
          <TimelinePanel page={page} act={act} />
        </aside>
      </div>
      {tool && <ToolDialog tool={tool} page={page} act={act} onClose={() => setTool(null)} />}
    </div>
  );
}

export function OrderPage() {
  const receipt = Number(useParams().receipt);
  return <OrderView key={receipt} receipt={receipt} />;
}
