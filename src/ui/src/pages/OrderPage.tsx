import { useState } from "react";
import { useParams } from "react-router-dom";
import { useIsPhone, useIsPhoneLandscape } from "../phone/usePhone";
import { BuyerPanel } from "./orders/BuyerPanel";
import { DesignStage } from "./orders/DesignStage";
import { NextCard } from "./orders/NextCard";
import { OrderHead, PhoneSteps, Stepper } from "./orders/OrderHead";
import { TimelinePanel } from "./orders/Timeline";
import { ToolDialog } from "./orders/ToolDialog";
import type { Tool } from "./orders/tools";
import { useOrderPage } from "./orders/useOrderPage";
import "./orders/orders.css";

/** One layout for every status: the design and the buyer on the left; the Next card, then
 * the timeline, on the right. A phone held upright stacks them in one column, the Next card
 * and the timeline before the buyer (interactions, *Phone*). */
function OrderView({ receipt }: { receipt: number }) {
  const { page, error, refusal, act } = useOrderPage(receipt);
  const [tool, setTool] = useState<Tool | null>(null);
  const phone = useIsPhone();
  const sideways = useIsPhoneLandscape();
  const upright = phone && !sideways;
  if (error)
    return (
      <p className="app__status" role="alert">
        {error}
      </p>
    );
  if (!page) return null;
  const design = <DesignStage page={page} act={act} onTool={setTool} />;
  const buyer = (
    <div className="ox-buyer-wrap">
      <BuyerPanel page={page} />
    </div>
  );
  const next = <NextCard page={page} act={act} refusal={refusal} onTool={setTool} phone={phone} />;
  const timeline = <TimelinePanel page={page} act={act} />;
  return (
    <div className={phone ? "ox-page ox-page--phone" : "ox-page"}>
      <div className="ox-top">
        <OrderHead page={page} />
        {phone ? <PhoneSteps page={page} /> : <Stepper page={page} />}
      </div>
      {upright ? (
        <div className="ox-column">
          {design}
          {next}
          {timeline}
          {buyer}
        </div>
      ) : (
        <div className="ox-grid">
          <div className="ox-left">
            {design}
            {buyer}
          </div>
          <aside className="ox-tl-panel" aria-label="Next step and timeline">
            {next}
            {timeline}
          </aside>
        </div>
      )}
      {tool && (
        <ToolDialog tool={tool} page={page} act={act} onClose={() => setTool(null)} phone={phone} />
      )}
    </div>
  );
}

export function OrderPage() {
  const receipt = Number(useParams().receipt);
  return <OrderView key={receipt} receipt={receipt} />;
}
