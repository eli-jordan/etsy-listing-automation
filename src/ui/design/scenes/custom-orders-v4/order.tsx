import { useState } from "react";
import { Shell } from "./_Shell";
import type { ToolId } from "./_order";
import { BuyerPanel, DesignStage, OrderHead, StatePicker, Stepper, TOOLS, TimelinePanel, ToolDialog, toolReason, useOrderPage } from "./_tools";

export const meta = {
  title: "Order · v4",
  viewport: "laptop",
  description:
    "One order page for every status: design, mockup and tools on the left; the timeline on the right opens at the newest, with the Next card pinned under it. Tools open as dialogs.",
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
            <div className="oxd-toolbar" role="toolbar" aria-label="Tools">
              {TOOLS.map((t) => {
                const reason = toolReason(d, t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    className="oxd-toolbtn"
                    disabled={reason !== null && t.id === "mockup"}
                    title={reason ?? t.hint}
                    onClick={() => setTool(t.id)}
                  >
                    {t.icon}
                    {t.label}
                  </button>
                );
              })}
            </div>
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
