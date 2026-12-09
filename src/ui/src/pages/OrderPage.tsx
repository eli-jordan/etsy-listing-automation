import { useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { isCustomOrder, type OrderPage } from "../api/orders";
import { useIsPhone, useIsPhoneLandscape } from "../phone/usePhone";
import { FollowUpNext } from "./followUps/FollowUpNext";
import { who } from "./followUps/followUpText";
import { BuyerPanel } from "./orders/BuyerPanel";
import { DesignStage } from "./orders/DesignStage";
import { AskingCard } from "./orders/MessageKind";
import { NextCard } from "./orders/NextCard";
import { OrderHead, OrderHeadRow, OrderStages } from "./orders/OrderHead";
import { ItemStage, OrderFacts } from "./orders/RegularOrder";
import { Timeline } from "./orders/Timeline";
import { TimelineDrawer } from "./orders/TimelineDrawer";
import { ToolDialog } from "./orders/ToolDialog";
import type { Tool } from "./orders/tools";
import { type OrderActions, useOrderPage } from "./orders/useOrderPage";
import "./followUps/followUps.css";
import "./orders/orders.css";

/** The left column: a custom order's design and buyer, a regular order's item and facts. */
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
      <div className="ox-buyer-wrap">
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
 * order's from the start. A phone held upright stacks the Next card, the design and the buyer
 * in one column, the timeline in a drawer from the right (interactions, *Phone*). */
function OrderView({ receipt }: { receipt: number }) {
  const { page, error, refusal, act, shown, reload } = useOrderPage(receipt);
  const [tool, setTool] = useState<Tool | null>(null);
  const orderPage = useRef<HTMLDivElement>(null);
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
    />
  );
  const left = <OrderLeft page={page} act={act} onTool={setTool} />;
  return (
    <div ref={orderPage} className={phone ? "ox-page ox-page--phone" : "ox-page"}>
      <div className="ox-top">
        <OrderTop page={page} phone={phone} />
        {upright && (
          <TimelineDrawer
            count={page.entries.filter((e) => !e.hidden).length}
            orderPage={orderPage}
          >
            {timeline}
          </TimelineDrawer>
        )}
      </div>
      {upright ? (
        <div className="ox-column">
          {next}
          {left}
        </div>
      ) : (
        <div className="ox-grid">
          <div className="ox-left">{left}</div>
          <aside className="ox-tl-panel" aria-label="Next step and timeline">
            {next}
            {timeline}
          </aside>
        </div>
      )}
      {tool && custom && (
        <ToolDialog
          tool={tool}
          page={custom}
          act={act}
          onClose={() => setTool(null)}
          phone={phone}
        />
      )}
    </div>
  );
}

export function OrderPage() {
  const receipt = Number(useParams().receipt);
  return <OrderView key={receipt} receipt={receipt} />;
}
