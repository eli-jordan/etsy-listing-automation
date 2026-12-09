import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { Link } from "react-router-dom";
import type { CustomOrderPage, OrderTone, Stage } from "../../api/orders";
import { StageChain } from "./StageChain";
import { currentStage } from "./stages";
import { OrderStatusTag } from "./OrderStatusTag";
import { etsyOrderUrl } from "./links";
import { buyerName, monthDay } from "./orderText";
import { LINK } from "./ui";

/** `status` overrides the order's own once follow-ups have it. */
export function OrderHead({
  page,
  status,
}: {
  page: CustomOrderPage;
  status?: { tone: OrderTone; label: string } | null;
}) {
  const { order, presentation } = page.custom;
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
    <div className="flex flex-wrap items-center gap-3 phone:flex-col phone:items-start phone:gap-[4px] phone-landscape:flex-row phone-landscape:items-baseline phone-landscape:[gap:4px_12px]">
      <Link to="/orders" className="back-crumb m-0 no-underline">
        <ArrowLeftIcon aria-hidden="true" />
        Orders
      </Link>
      <div className="page-head m-0 flex-wrap gap-y-[4px] p-0 [border:0] phone:mb-3 phone:gap-2">
        <h1 className="page-head__title text-[24px] [font-variant-numeric:tabular-nums] phone:text-[22px] phone-landscape:text-[19px]">
          #{receipt}
        </h1>
        <OrderStatusTag tone={tone} label={label} />
        <span className="page-head__meta">{facts.join(" · ")}</span>
        <div className="page-head__actions">
          <a className={LINK} href={etsyOrderUrl(receipt)} target="_blank" rel="noreferrer">
            <ArrowSquareOutIcon aria-hidden="true" /> Open order on Etsy
          </a>
        </div>
      </div>
    </div>
  );
}

/** The order page's stages across the top; a phone, with no room for the names, says which
 * step the order is at under the chain. Not the stage's name: that names the step still to
 * come ("Shipped" for an order not shipped yet), and the status above says where it stands. */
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
        <div className="text-[12.5px] text-ink-70">{`Step ${at + 1} of ${stages.length}`}</div>
      )}
    </>
  );
}
