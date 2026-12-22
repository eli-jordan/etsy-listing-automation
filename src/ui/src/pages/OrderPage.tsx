/* eslint-disable sonarjs/cognitive-complexity -- throwaway prototype, never merged */
import { useState } from "react";
import { proto } from "../proto/flags";
import { OrderAtOnce } from "../proto/Instant";
import { OrderQueue } from "../proto/OrderQueue";
import { QueueStrip } from "../proto/QueueStrip";
import { layout, OrderLayout } from "../proto/OrderLayouts";
import { picking, ProofPick } from "../proto/ProofPick";
import { BackLink } from "../components/ui/PageHead";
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

/** One layout for every order and status: the design (a regular order's item) and the buyer
 * (its facts) on the left; the Next card, then the timeline, on the right. A custom order's
 * proof steps own the Next card until it ships, then its follow-ups do, as they do a regular
 * order's from the start. A phone stacks them under the order's picture (interactions,
 * *Phone*). */
function OrderView({ receipt }: { receipt: number }) {
  const { page, error } = useOrderPage(receipt);
  usePageUsable(Boolean(page));
  const [tool, setTool] = useState<Tool | null>(null);
  const phone = useIsPhone();
  if (error)
    return (
      <p className="app__status" role="alert">
        {error}
      </p>
    );
  if (!page) return proto("instant") ? <OrderAtOnce receipt={receipt} /> : null;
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
    />
  );
  const left = <OrderLeft page={page} onTool={setTool} />;
  const dialog = tool && custom && (
    <ToolDialog tool={tool} page={custom} onClose={() => setTool(null)} />
  );
  if (proto("proof") && custom && picking(custom))
    return (
      <div className="px-pick-page">
        <BackLink crumb={{ label: "Orders", to: "/orders" }} pinned />
        <ProofPick page={custom} onTool={setTool} />
        <div className="px-more">
          <BuyerPanel page={custom} />
          {timeline}
        </div>
        {dialog}
      </div>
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
  if (layout)
    return (
      <>
        <OrderLayout
          receipt={receipt}
          head={<OrderHead page={page} />}
          sides={<OrderSides page={page} />}
          stages={<OrderStages stages={page.stages} waiting={page.waiting} />}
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
        <OrderTop page={page} />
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
  const phone = useIsPhone();
  return (
    <div className="px-ordwrap">
      {proto("queue") && <OrderQueue receipt={receipt} />}
      <OrderView key={receipt} receipt={receipt} />
      {layout === "qd" && <QueueStrip receipt={receipt} phone={phone} />}
    </div>
  );
}
