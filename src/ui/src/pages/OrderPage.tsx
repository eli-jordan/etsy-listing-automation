import { type ReactNode, useState } from "react";
import { useParams } from "react-router-dom";
import { isCustomOrder, type OrderPage } from "../api/orders";
import { useIsPhone } from "../phone/usePhone";
import { FollowUpNext } from "./followUps/FollowUpNext";
import { BuyerPanel } from "./orders/BuyerPanel";
import { DesignStage } from "./orders/DesignStage";
import { AskingCard } from "./orders/MessageKind";
import { NextCard } from "./orders/NextCard";
import { OrderHead, OrderStages } from "./orders/OrderHead";
import { ItemStage, OrderFacts } from "./orders/RegularOrder";
import { OrderGlass } from "./orders/OrderGlass";
import { OrderSides } from "./orders/OrderSides";
import { Outgoing } from "./orders/Outgoing";
import { useShipByDraft } from "./orders/review";
import { ReviewProvider } from "./orders/ReviewButton";
import { ShipByCard } from "./orders/ShipBy";
import { Timeline } from "./orders/Timeline";
import { ToolDialog } from "./orders/ToolDialog";
import type { Tool } from "./orders/tools";
import { useOrderPage } from "./orders/useOrderPage";
import { BUYER_WRAP } from "./orders/ui";
import "./orders/orders.css";
import { usePageUsable } from "../telemetry/usable";

function OrderLeft({ page, onTool }: { page: OrderPage; onTool: (tool: Tool) => void }) {
  if (!isCustomOrder(page))
    return (
      <>
        <ItemStage row={page.follow_up} />
        <OrderFacts page={page} />
      </>
    );
  return (
    <>
      <DesignStage page={page} onTool={onTool} />
      <div className={BUYER_WRAP}>
        <BuyerPanel page={page} />
      </div>
    </>
  );
}

/** The head, the people and dates, and the stepper. */
function OrderTop({ page }: { page: OrderPage }) {
  return (
    <>
      <OrderHead page={page} />
      <OrderSides page={page} />
      <OrderStages stages={page.stages} waiting={page.waiting} />
    </>
  );
}

// The padding a column's negative margin takes back keeps focus rings and the cards' shadows
// clear of the edges it scrolls under.
const LEFT_COLUMN =
  "two-columns:-mt-1 two-columns:-mr-5 two-columns:-ml-1 two-columns:h-[calc(100%+var(--space-1))] two-columns:overflow-y-auto two-columns:pt-1 two-columns:pb-4 two-columns:pl-1";
const RIGHT_COLUMN =
  "flex flex-col gap-3 two-columns:-mx-3 two-columns:-mt-1 two-columns:overflow-y-auto two-columns:px-3 two-columns:pt-1";

/** Its scroller reaches into the gap beside it and its content keeps the column's own width, so
 * a scrollbar takes no room from the pictures. */
function LeftColumn({ children }: { children: ReactNode }) {
  return (
    <div className="ox-left @container min-w-0">
      <div className={LEFT_COLUMN}>
        <div className="flex w-[100cqw] flex-col gap-3">{children}</div>
      </div>
    </div>
  );
}

/** One layout for every order and status: the head, then the design (a regular order's item) and
 * the buyer (its facts) on the left; the Next card, then the timeline, on the right. Each column
 * scrolls by itself, and a narrow window stacks them. A custom order's proof steps own the Next
 * card until it ships, then its follow-ups do, as they do a regular order's from the start. A
 * phone stacks them under the order's picture (interactions, *Phone*). */
function OrderView({ receipt }: { receipt: number }) {
  const { page, error } = useOrderPage(receipt);
  usePageUsable(Boolean(page));
  const [tool, setTool] = useState<Tool | null>(null);
  const phone = useIsPhone();
  const { shipBy } = useShipByDraft();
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
  const card =
    custom && !followed ? (
      <NextCard page={custom} onTool={setTool} />
    ) : (
      <FollowUpNext page={page} />
    );
  const next = (
    <>
      {page.asking && <AskingCard asking={page.asking} receipt={receipt} />}
      <ShipByCard page={page} />
      {page.next_step.kind !== "ship_by" && card}
    </>
  );
  const timeline = (
    <Timeline
      entries={page.entries}
      receipt={receipt}
      conversationId={page.conversation_id}
      rerun={custom !== null}
      place={phone ? "phone" : "desktop"}
      delivered={page.delivered}
      outgoing={(page.outgoing || page.draft || shipBy) && <Outgoing page={page} />}
    />
  );
  const left = <OrderLeft page={page} onTool={setTool} />;
  const dialog = tool && custom && (
    <ToolDialog tool={tool} page={custom} onClose={() => setTool(null)} />
  );
  if (phone)
    return (
      <>
        <OrderGlass
          page={page}
          top={<OrderTop page={page} />}
          next={next}
          left={left}
          timeline={timeline}
        />
        {dialog}
      </>
    );
  return (
    <div className="ox-page flex flex-col gap-4 two-columns:grid two-columns:min-h-0 two-columns:flex-1 two-columns:grid-cols-[minmax(0,1fr)_minmax(380px,44%)] two-columns:grid-rows-[minmax(0,1fr)] two-columns:gap-6">
      <LeftColumn>
        <div className="flex flex-col gap-2">
          <OrderTop page={page} />
        </div>
        {left}
      </LeftColumn>
      <aside className={RIGHT_COLUMN} aria-label="Next step and timeline">
        {next}
        {timeline}
      </aside>
      {dialog}
    </div>
  );
}

export function OrderPage() {
  const receipt = Number(useParams().receipt);
  return (
    <ReviewProvider key={receipt}>
      <OrderView receipt={receipt} />
    </ReviewProvider>
  );
}
