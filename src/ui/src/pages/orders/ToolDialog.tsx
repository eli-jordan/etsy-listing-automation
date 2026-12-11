import { useRef, useState } from "react";
import { WideDialog } from "../../components/WideDialog";
import { orderDesign } from "../../api/mockupPreviews";
import { type OrderMockup, type CustomOrderPage, setOrderMockup } from "../../api/orders";
import { MockupPicker } from "../../mockups/MockupPicker";
import { PhoneScreen } from "../../phone/PhoneScreen";
import { useIsPhone } from "../../phone/usePhone";
import { DesignEditor } from "./DesignEditor";
import type { Tool } from "./tools";
import { useReceiptAction } from "./useOrderPage";
import { LOCKED } from "./ui";
import { ErrorText } from "../../components/ui/ErrorText";

const TITLE: Record<Tool, string> = { design: "Design editor", mockup: "Mockup" };

/** A tool over most of the screen, the order page dimmed behind it; on a phone, a
 * full-screen sheet. It shows the live page, so a run's progress and a status change reach
 * it while it is open. */
export function ToolDialog({
  tool,
  page,
  onClose,
}: {
  tool: Tool;
  page: CustomOrderPage;
  onClose: () => void;
}) {
  const phone = useIsPhone();
  const body =
    tool === "design" ? <DesignEditor page={page} sheet={phone} /> : <MockupTool page={page} />;
  if (phone)
    return (
      <PhoneScreen title={TITLE[tool]} onClose={onClose} className="ox-sheet">
        <p className="mx-0 mt-0 mb-3 text-sm text-ink-soft">{facts(page.custom)}</p>
        {body}
      </PhoneScreen>
    );
  return (
    <WideDialog title={TITLE[tool]} meta={facts(page.custom)} onClose={onClose}>
      {body}
    </WideDialog>
  );
}

function facts({ order }: CustomOrderPage["custom"]): string {
  return `#${order.receipt} · ${order.buyer_first_name ?? "Buyer"} · ${order.variant.colour} · ${order.variant.size}`;
}

/** interactions, *Mockup*: the shared picker in order mode; changes stay on this order.
 * The picker shows the seller's own latest choice while saves are on their way, so a page
 * reload mid-save can't snap it back. A nudge made during a save is sent once it lands, in the
 * same write. With nothing pending it follows the page, so another open page's change shows
 * here too. */
function MockupTool({ page }: { page: CustomOrderPage }) {
  const { order } = page.custom;
  const saved = order.mockup ?? null;
  const { run, busy, refusal } = useReceiptAction(order.receipt);
  const [choice, setChoice] = useState<OrderMockup | null>(saved);
  const [followed, setFollowed] = useState<OrderMockup | null | undefined>(saved);
  const queued = useRef<{ choice: OrderMockup | null } | null>(null);
  const saving = useRef(false);
  if (!busy && saved !== followed) {
    setFollowed(saved);
    setChoice(saved);
  }
  const save = async (wanted: OrderMockup | null) => {
    let answer = await setOrderMockup(order.receipt, wanted);
    for (let next = queued.current; next; next = queued.current) {
      queued.current = null;
      answer = await setOrderMockup(order.receipt, next.choice);
    }
    return answer;
  };
  const change = (wanted: OrderMockup | null) => {
    setChoice(wanted);
    if (saving.current) {
      queued.current = { choice: wanted };
      return;
    }
    saving.current = true;
    void run(() => save(wanted)).then(() => {
      saving.current = false;
      queued.current = null;
      // Follow the page again; after a refusal that is the order's real mockup.
      setFollowed(undefined);
    });
  };
  if (order.current_version === null)
    return <p className={LOCKED}>No design yet. The mockup opens once there is a design.</p>;
  return (
    <>
      {refusal && <ErrorText>{refusal}</ErrorText>}
      <MockupPicker
        mode="order"
        colours={[page.custom.colour_slug]}
        design={orderDesign(order.receipt, `versions/${order.current_version}.png`)}
        value={choice}
        listingDefault={page.custom.listing_mockup}
        locked={page.custom.presentation.tools.mockup_lock}
        onChange={change}
      />
    </>
  );
}
