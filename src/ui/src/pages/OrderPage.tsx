import { type ReactNode, useLayoutEffect, useState } from "react";
import { useNavigationType, useParams } from "react-router-dom";
import { isCustomOrder, type OrderPage } from "../api/orders";
import { useIsPhone } from "../phone/usePhone";
import { FollowUpNext } from "./followUps/FollowUpNext";
import { BuyerPanel } from "./orders/BuyerPanel";
import { DesignStage } from "./orders/DesignStage";
import { AskingCard } from "./orders/MessageKind";
import { NextCard } from "./orders/NextCard";
import { OrderHead, OrderStages } from "./orders/OrderHead";
import { ItemStage, OrderFacts } from "./orders/RegularOrder";
import { useNeedsYouQueue } from "./orders/needsYouQueue";
import { OrderGlass } from "./orders/OrderGlass";
import { OrderSides } from "./orders/OrderSides";
import { OrderStrip } from "./orders/OrderStrip";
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
  "two-columns:-mt-1 two-columns:-mr-5 two-columns:-ml-1 two-columns:h-[calc(100%+var(--space-1))] two-columns:overflow-y-auto two-columns:pt-1 two-columns:pb-(--foot) two-columns:pl-1";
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
function OrderView({ receipt, stepped }: { receipt: number; stepped: boolean }) {
  const { page, error } = useOrderPage(receipt, { stepped });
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
      versionLabels={custom?.custom.presentation.version_labels ?? {}}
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
    <div className="flex flex-col gap-4 pb-(--foot) two-columns:pb-0 two-columns:grid two-columns:min-h-0 two-columns:flex-1 two-columns:grid-cols-[var(--left-column)_minmax(0,1fr)] two-columns:grid-rows-[minmax(0,1fr)] two-columns:gap-6">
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

/** Whether the order on screen was reached from another one, rather than from another page. */
function useStepped(receipt: number): boolean {
  const [seen, setSeen] = useState({ receipt, stepped: false });
  if (seen.receipt !== receipt) setSeen({ receipt, stepped: true });
  const back = useNavigationType() === "POP";
  useLayoutEffect(() => {
    // Going back, the browser returns to where the order was scrolled to.
    if (seen.stepped && !back) window.scrollTo(0, 0);
  }, [seen, back]);
  return seen.stepped;
}

const COLUMNS =
  "[--left-column:calc(100%_-_max(380px,44%)_-_var(--space-6))] ox-page relative flex flex-1 flex-col two-columns:min-h-0";
/** What the page keeps clear below its last line: the strip's height and room around it. */
const FOOT = { strip: "[--foot:calc(52px_+_2*var(--space-6))]", none: "[--foot:var(--space-6)]" };

/** Each order is a page of its own; the strip stays while the seller goes from one to the next. */
export function OrderPage() {
  const receipt = Number(useParams().receipt);
  const stepped = useStepped(receipt);
  const queue = useNeedsYouQueue(receipt);
  const phone = useIsPhone();
  const order = (
    <ReviewProvider key={receipt}>
      <OrderView receipt={receipt} stepped={stepped} />
    </ReviewProvider>
  );
  const strip = queue && <OrderStrip receipt={receipt} queue={queue} />;
  if (phone)
    return (
      <>
        {order}
        {strip}
      </>
    );
  return (
    <div className={`${COLUMNS} ${queue ? FOOT.strip : FOOT.none}`}>
      {order}
      {strip}
    </div>
  );
}
