import { useState } from "react";
import { Shell } from "./_Shell";
import type { ToolId } from "./_order";
import { BuyerPanel, DesignStage, OrderHead, StatePicker, Stepper, TimelinePanel, ToolDialog, useOrderPage } from "./_tools";

export const meta = {
  title: "Order · v8",
  viewport: "laptop",
  description:
    "One order page for every status: design and mockup on the left, each with an Edit button that opens its tool as a dialog; the Next card and the timeline (opened at the newest) on the right.",
};

/** `receipt` and `initialTool` let a harness open another order or a tool; the canvas uses the defaults. */
export default function Order({ receipt, initialTool }: { receipt?: string; initialTool?: ToolId } = {}) {
  const page = useOrderPage(receipt);
  const { d } = page;
  const [tool, setTool] = useState<ToolId | null>(initialTool ?? null);
  return (
    <Shell>
      <div className="oxd-page">
        <StatePicker page={page} />
        <div className="oxd-top">
          <OrderHead d={d} />
          <Stepper d={d} />
        </div>

        <div className="oxd-grid">
          <div className="oxd-left">
            <DesignStage page={page} onTool={setTool} />
            <div className="oxd-buyer">
              <BuyerPanel d={d} />
            </div>
          </div>

          <TimelinePanel page={page} onTool={setTool} />
        </div>

        {tool && <ToolDialog tool={tool} page={page} onClose={() => setTool(null)} />}
      </div>
    </Shell>
  );
}
