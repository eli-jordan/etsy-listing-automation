import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { orderDesign } from "../../api/mockupPreviews";
import { type OrderMockup, type OrderPage, setOrderMockup } from "../../api/orders";
import { MockupPicker } from "../../mockups/MockupPicker";
import { PhoneScreen } from "../../phone/PhoneScreen";
import { useModalKeys } from "../admin/useModalKeys";
import { DesignEditor } from "./DesignEditor";
import type { Tool } from "./tools";
import type { OrderActions } from "./useOrderPage";

const TITLE: Record<Tool, string> = { design: "Design editor", mockup: "Mockup" };

/** A tool over most of the screen, the order page dimmed behind it; on a `phone`, a
 * full-screen sheet. It shows the live page, so a run's progress and a status change reach
 * it while it is open. */
export function ToolDialog({
  tool,
  page,
  act,
  onClose,
  phone = false,
}: {
  tool: Tool;
  page: OrderPage;
  act: OrderActions;
  onClose: () => void;
  phone?: boolean;
}) {
  const body =
    tool === "design" ? (
      <DesignEditor page={page} act={act} />
    ) : (
      <MockupTool page={page} act={act} />
    );
  if (phone)
    return (
      <PhoneScreen title={TITLE[tool]} onClose={onClose} className="ox-sheet">
        <p className="ox-sheet__meta co-muted co-small">{facts(page)}</p>
        {body}
      </PhoneScreen>
    );
  return <ToolModal tool={tool} page={page} onClose={onClose} body={body} />;
}

function facts({ order }: OrderPage): string {
  return `#${order.receipt} · ${order.buyer_first_name ?? "Buyer"} · ${order.variant.colour} · ${order.variant.size}`;
}

function ToolModal({
  tool,
  page,
  onClose,
  body,
}: {
  tool: Tool;
  page: OrderPage;
  onClose: () => void;
  body: ReactNode;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useModalKeys(dialog, onClose);
  useEffect(() => close.current?.focus(), []);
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
          <span className="co-muted co-small">{facts(page)}</span>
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
        <div className="oxd-modal__body">{body}</div>
        <div className="oxd-modal__foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

/** interactions, *Mockup*: the shared picker in order mode; changes stay on this order.
 * The picker shows the seller's own latest choice while saves are on their way, so a page
 * reload mid-save can't snap it back; saves go one at a time and a nudge made during one is
 * sent once it lands. With nothing pending it follows the page, so another open page's
 * change shows here too. */
function MockupTool({ page, act }: { page: OrderPage; act: OrderActions }) {
  const { order } = page;
  const saved = order.mockup ?? null;
  const [refusal, setRefusal] = useState("");
  const [choice, setChoice] = useState<OrderMockup | null>(saved);
  const [saving, setSaving] = useState(false);
  const [followed, setFollowed] = useState<OrderMockup | null | undefined>(saved);
  const next = useRef<{ choice: OrderMockup | null } | null>(null);
  if (!saving && saved !== followed) {
    setFollowed(saved);
    setChoice(saved);
  }
  const save = (wanted: OrderMockup | null) => {
    setSaving(true);
    void act(() => setOrderMockup(order.receipt, wanted)).then((why) => {
      setRefusal(why);
      const queued = next.current;
      next.current = null;
      if (queued && !why) return save(queued.choice);
      // Follow the page again; after a refusal that is the order's real mockup.
      setFollowed(undefined);
      setSaving(false);
    });
  };
  const change = (wanted: OrderMockup | null) => {
    setChoice(wanted);
    if (saving) next.current = { choice: wanted };
    else save(wanted);
  };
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
        value={choice}
        listingDefault={page.listing_mockup}
        locked={page.presentation.tools.mockup_lock}
        onChange={change}
      />
    </>
  );
}
