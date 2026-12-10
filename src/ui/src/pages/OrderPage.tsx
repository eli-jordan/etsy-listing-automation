import { useState } from "react";
import { useParams } from "react-router-dom";
import { isCustomOrder, type OrderPage } from "../api/orders";
import { useIsPhone } from "../phone/usePhone";
import { FollowUpNext } from "./followUps/FollowUpNext";
import { who } from "./followUps/followUpText";
import { BuyerPanel } from "./orders/BuyerPanel";
import { DesignStage } from "./orders/DesignStage";
import { AskingCard } from "./orders/MessageKind";
import { NextCard } from "./orders/NextCard";
import { OrderHead, OrderHeadRow, OrderStages } from "./orders/OrderHead";
import { ItemStage, OrderFacts } from "./orders/RegularOrder";
import { OrderGlass } from "./orders/OrderGlass";
import { Timeline } from "./orders/Timeline";
import { ToolDialog } from "./orders/ToolDialog";
import type { Tool } from "./orders/tools";
import { type OrderActions, useOrderPage } from "./orders/useOrderPage";
import { BUYER_WRAP } from "./orders/ui";
import "./orders/orders.css";

function OrderLeft({
  page,
  act,
  onTool,
}: {
  page: OrderPage;
  act: OrderActions;
  onTool: (tool: Tool) => void;
}) {
  if (!isCustomOrder(page))
    return (
      <>
        <ItemStage row={page.follow_up} />
        <OrderFacts page={page} />
      </>
    );
  return (
    <>
      <DesignStage page={page} act={act} onTool={onTool} />
      <div className={BUYER_WRAP}>
        <BuyerPanel page={page} />
      </div>
    </>
  );
}

/** The head and stepper; the follow-up's status replaces the custom part's once it owns the
 * receipt. */
function OrderTop({ page, phone }: { page: OrderPage; phone: boolean }) {
  const row = page.follow_up;
  const followed = page.phase === "follow_ups";
  const custom = isCustomOrder(page) ? page : null;
  const facts = [who(page), row.product, row.items[0]?.variant].filter((fact): fact is string =>
    Boolean(fact),
  );
  return (
    <>
      {custom ? (
        <OrderHead page={custom} status={followed ? row : null} />
      ) : (
        <OrderHeadRow receipt={page.receipt} tone={row.tone} label={row.label} facts={facts} />
      )}
      <OrderStages
        stages={page.stages}
        phone={phone}
        waiting={(custom && !followed ? custom.custom.presentation : row).group === "waiting"}
      />
    </>
  );
}

/** One layout for every order and status: the design (a regular order's item) and the buyer
 * (its facts) on the left; the Next card, then the timeline, on the right. A custom order's
 * proof steps own the Next card until it ships, then its follow-ups do, as they do a regular
 * order's from the start. A phone stacks them under the order's picture (interactions,
 * *Phone*). */
function OrderView({ receipt }: { receipt: number }) {
  const { page, error, refusal, act, shown, reload } = useOrderPage(receipt);
  const [tool, setTool] = useState<Tool | null>(null);
  const phone = useIsPhone();
  if (error)
    return (
      <p className="app__status" role="alert">
        {error}
      </p>
    );
  if (!page) return null;
  const custom = isCustomOrder(page) ? page : null;
  // Once the receipt's follow-ups own it, they take the Next card's place.
  const followed = page.phase === "follow_ups";
  // A seller message's tag moves the custom part or the follow-up: the page carries both.
  const onTagged = () => void reload().catch(() => {});
  const card =
    custom && !followed ? (
      <NextCard page={custom} act={act} refusal={refusal} onTool={setTool} phone={phone} />
    ) : (
      <FollowUpNext page={page} phone={phone} onChange={shown} />
    );
  const next = page.asking ? (
    <>
      <AskingCard asking={page.asking} receipt={receipt} onTagged={onTagged} />
      {card}
    </>
  ) : (
    card
  );
  const timeline = (
    <Timeline
      entries={page.entries}
      receipt={receipt}
      conversationId={page.conversation_id}
      act={custom ? act : null}
      onTagged={onTagged}
      place={phone ? "phone" : "desktop"}
    />
  );
  const left = <OrderLeft page={page} act={act} onTool={setTool} />;
  const dialog = tool && custom && (
    <ToolDialog tool={tool} page={custom} act={act} onClose={() => setTool(null)} phone={phone} />
  );
  if (phone)
    return (
      <>
        <OrderGlass
          page={page}
          top={<OrderTop page={page} phone />}
          next={next}
          left={left}
          timeline={timeline}
        />
        {dialog}
      </>
    );
  // A narrow window (a laptop window at half width) stacks the design above the Next card and
  // the timeline, and the page scrolls.
  return (
    <div className="flex h-[calc(100vh-2*var(--space-6))] min-h-[560px] flex-col [@media(max-width:1100px)]:h-auto">
      <div className="mb-3 flex flex-none flex-col gap-2">
        <OrderTop page={page} phone={false} />
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(380px,44%)] gap-4 [@media(max-width:1100px)]:grid-cols-[minmax(0,1fr)]">
        <div className="ox-left flex min-h-0 flex-col gap-3 overflow-auto pr-[2px] [@media(max-width:1100px)]:overflow-visible">
          {left}
        </div>
        <aside className="flex min-h-0 flex-col gap-3" aria-label="Next step and timeline">
          {next}
          {timeline}
        </aside>
      </div>
      {dialog}
    </div>
  );
}

export function OrderPage() {
  const receipt = Number(useParams().receipt);
  return <OrderView key={receipt} receipt={receipt} />;
}
