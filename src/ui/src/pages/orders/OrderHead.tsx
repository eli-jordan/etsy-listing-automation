import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { Link } from "react-router-dom";
import type { OrderPage, OrderTone, Stage } from "../../api/orders";
import { StageChain } from "./StageChain";
import { currentStage, stageName } from "./stages";
import { OrderStatusTag } from "./OrderStatusTag";
import { etsyOrderUrl } from "./links";
import { buyerName, monthDay } from "./orderText";

/** `status` overrides the order's own once follow-ups have it. */
export function OrderHead({
  page,
  status,
}: {
  page: OrderPage;
  status?: { tone: OrderTone; label: string } | null;
}) {
  const { order, presentation } = page;
  const facts = [
    buyerName(order.buyer_first_name),
    order.listing,
    order.variant.colour,
    order.variant.size,
    ...(order.ship_by ? [`ship by ${monthDay(order.ship_by)}`] : []),
  ];
  return (
    <OrderHeadRow
      receipt={order.receipt}
      tone={status?.tone ?? presentation.tone}
      label={status?.label ?? presentation.label}
      facts={facts}
    />
  );
}

/** Back to Orders, then the receipt, its status and its facts: every order page's head. */
export function OrderHeadRow({
  receipt,
  tone,
  label,
  facts,
}: {
  receipt: number;
  tone: OrderTone;
  label: string;
  facts: string[];
}) {
  return (
    <div className="ox-headrow">
      <Link to="/orders" className="back-crumb">
        <ArrowLeftIcon aria-hidden="true" />
        Orders
      </Link>
      <div className="page-head ox-head">
        <h1 className="page-head__title co-num">#{receipt}</h1>
        <OrderStatusTag tone={tone} label={label} />
        <span className="page-head__meta">{facts.join(" · ")}</span>
        <div className="page-head__actions">
          <a className="ox-link" href={etsyOrderUrl(receipt)} target="_blank" rel="noreferrer">
            <ArrowSquareOutIcon aria-hidden="true" /> Open order on Etsy
          </a>
        </div>
      </div>
    </div>
  );
}

/** The order page's stages across the top; a phone, with no room for the names, says the
 * current one under the chain. */
export function OrderStages({
  stages,
  phone,
  waiting,
}: {
  stages: Stage[];
  phone: boolean;
  waiting: boolean;
}) {
  const at = currentStage(stages);
  return (
    <>
      <StageChain stages={stages} waiting={waiting} size="page" />
      {phone && (
        <div
          className="ox-stage-caption"
          role="group"
          aria-label={`Step ${at + 1} of ${stages.length}: ${stageName(stages)}`}
        >
          {`Step ${at + 1} of ${stages.length} ·`} <strong>{stageName(stages)}</strong>
        </div>
      )}
    </>
  );
}
