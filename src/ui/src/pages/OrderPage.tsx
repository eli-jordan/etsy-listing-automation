import { useRef, useState } from "react";
import { useParams } from "react-router-dom";
import type { FollowUpRow } from "../api/followUps";
import { useIsPhone, useIsPhoneLandscape } from "../phone/usePhone";
import { FollowUpNext } from "./followUps/FollowUpNext";
import { useFollowUp } from "./followUps/useFollowUp";
import { BuyerPanel } from "./orders/BuyerPanel";
import { DesignStage } from "./orders/DesignStage";
import { AskingCard } from "./orders/MessageKind";
import { NextCard } from "./orders/NextCard";
import { OrderHead, OrderStages } from "./orders/OrderHead";
import { RegularOrder } from "./orders/RegularOrder";
import { TimelinePanel } from "./orders/Timeline";
import { TimelineDrawer } from "./orders/TimelineDrawer";
import { ToolDialog } from "./orders/ToolDialog";
import type { Tool } from "./orders/tools";
import { useOrderPage } from "./orders/useOrderPage";
import { useOrderStream } from "./orders/useOrderStream";
import "./followUps/followUps.css";
import "./orders/orders.css";

/** One layout for every status: the design and the buyer on the left; the Next card, then
 * the timeline, on the right. A phone held upright stacks the Next card, the design and the
 * buyer in one column, the timeline in a drawer from the right (interactions, *Phone*). */
function CustomOrder({
  receipt,
  followUp,
  onFollowUp,
  reloadFollowUp,
}: {
  receipt: number;
  followUp: FollowUpRow | null;
  onFollowUp: (row: FollowUpRow) => void;
  reloadFollowUp: () => void;
}) {
  const { page, error, refusal, act, reload } = useOrderPage(receipt);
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
  const design = <DesignStage page={page} act={act} onTool={setTool} />;
  const buyer = (
    <div className="ox-buyer-wrap">
      <BuyerPanel page={page} />
    </div>
  );
  // Once the receipt's follow-ups own it, they take the Next card's place.
  const followed = page.phase === "follow_ups" ? followUp : null;
  const stages = page.stages;
  // The follow-up's actions change the receipt's stepper and timeline, which the page carries.
  const onFollowed = (row: FollowUpRow) => {
    onFollowUp(row);
    reload().catch(() => {});
  };
  // A seller message's tag moves the custom part or the follow-up: both reload.
  const onTagged = () => {
    reloadFollowUp();
    reload().catch(() => {});
  };
  const card = followed ? (
    <FollowUpNext row={followed} phone={phone} onChange={onFollowed} />
  ) : (
    <NextCard page={page} act={act} refusal={refusal} onTool={setTool} phone={phone} />
  );
  const next = page.asking ? (
    <>
      <AskingCard asking={page.asking} receipt={receipt} onTagged={onTagged} />
      {card}
    </>
  ) : (
    card
  );
  const timeline = <TimelinePanel page={page} act={act} onTagged={onTagged} />;
  return (
    <div ref={orderPage} className={phone ? "ox-page ox-page--phone" : "ox-page"}>
      <div className="ox-top">
        <OrderHead page={page} status={followed} />
        <OrderStages
          stages={stages}
          phone={phone}
          waiting={(followed ?? page.presentation).group === "waiting"}
        />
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
          {design}
          {buyer}
        </div>
      ) : (
        <div className="ox-grid">
          <div className="ox-left">
            {design}
            {buyer}
          </div>
          <aside className="ox-tl-panel" aria-label="Next step and timeline">
            {next}
            {timeline}
          </aside>
        </div>
      )}
      {tool && (
        <ToolDialog tool={tool} page={page} act={act} onClose={() => setTool(null)} phone={phone} />
      )}
    </div>
  );
}

/** A regular order shows its follow-ups, loaded again as its log hears each fact; a custom
 * order its proof steps, then its follow-ups once it ships. An order the follow-ups don't know
 * yet is taken for a custom one. */
function OrderView({ receipt }: { receipt: number }) {
  const followUp = useFollowUp(receipt);
  const regular = followUp.row && !followUp.row.custom ? followUp.row : null;
  useOrderStream(
    receipt,
    regular ? regular.logged : null,
    regular?.standing === "cancelled",
    followUp.reload,
  );
  if (!followUp.loaded) return null;
  if (followUp.row && !followUp.row.custom)
    return <RegularOrder row={followUp.row} onChange={followUp.show} onTagged={followUp.reload} />;
  return (
    <CustomOrder
      receipt={receipt}
      followUp={followUp.row}
      onFollowUp={followUp.show}
      reloadFollowUp={followUp.reload}
    />
  );
}

export function OrderPage() {
  const receipt = Number(useParams().receipt);
  return <OrderView key={receipt} receipt={receipt} />;
}
