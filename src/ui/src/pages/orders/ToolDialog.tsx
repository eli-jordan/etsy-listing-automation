import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useRef, useState } from "react";
import { orderDesign } from "../../api/mockupPreviews";
import { type OrderPage, setOrderMockup } from "../../api/orders";
import { MockupPicker } from "../../mockups/MockupPicker";
import { useModalKeys } from "../admin/useModalKeys";
import { DesignEditor } from "./DesignEditor";
import { mockupLock, type Tool } from "./tools";
import type { OrderActions } from "./useOrderPage";

const TITLE: Record<Tool, string> = { design: "Design editor", mockup: "Mockup" };

/** A tool over most of the screen, the order page dimmed behind it. It shows the live page,
 * so a run's progress and a status change reach it while it is open. */
export function ToolDialog({
  tool,
  page,
  act,
  onClose,
}: {
  tool: Tool;
  page: OrderPage;
  act: OrderActions;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useModalKeys(dialog, onClose);
  useEffect(() => close.current?.focus(), []);
  const { order } = page;
  return (
    <div className="oxd-modal-root">
      <div className="modal-backdrop" onClick={onClose} />
      <div
        className="oxd-modal"
        role="dialog"
        aria-modal="true"
        aria-label={TITLE[tool]}
        ref={dialog}
      >
        <div className="oxd-modal__head">
          <h2>{TITLE[tool]}</h2>
          <span className="co-muted co-small">
            {`#${order.receipt} · ${order.buyer_first_name ?? "Buyer"} · ${order.variant.colour} · ${order.variant.size}`}
          </span>
          <button
            type="button"
            className="oxd-close"
            aria-label="Close"
            onClick={onClose}
            ref={close}
          >
            <XIcon aria-hidden="true" />
          </button>
        </div>
        <div className="oxd-modal__body">
          {tool === "design" ? (
            <DesignEditor page={page} act={act} />
          ) : (
            <MockupTool page={page} act={act} />
          )}
        </div>
        <div className="oxd-modal__foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

/** interactions, *Mockup*: the shared picker in order mode; changes stay on this order. */
function MockupTool({ page, act }: { page: OrderPage; act: OrderActions }) {
  const { order } = page;
  const [refusal, setRefusal] = useState("");
  if (order.current_version === null)
    return (
      <p className="ox-tool__locked">No design yet. The mockup opens once there is a design.</p>
    );
  return (
    <>
      {refusal && (
        <p className="ox-refused" role="alert">
          {refusal}
        </p>
      )}
      <MockupPicker
        mode="order"
        colours={[page.colour_slug]}
        design={orderDesign(order.receipt, `versions/${order.current_version}.png`)}
        value={order.mockup ?? null}
        listingDefault={page.listing_mockup}
        locked={mockupLock(order)}
        onChange={(choice) =>
          void act(() => setOrderMockup(order.receipt, choice)).then(setRefusal)
        }
      />
    </>
  );
}
