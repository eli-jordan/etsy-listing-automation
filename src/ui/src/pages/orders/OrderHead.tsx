import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { MinusIcon } from "@phosphor-icons/react/dist/csr/Minus";
import { Link } from "react-router-dom";
import type { OrderPage, OrderTone, Stage } from "../../api/orders";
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

function StepDot({ state, index }: { state: Stage["state"]; index: number }) {
  if (state === "done") return <CheckIcon weight="bold" size={10} />;
  if (state === "skipped") return <MinusIcon weight="bold" size={10} />;
  return <>{state === "warn" ? "!" : index + 1}</>;
}

/** The first stage not behind the order: the one it is at. */
function currentIndex(stages: Stage[]): number {
  const at = stages.findIndex((s) => s.state === "now" || s.state === "warn");
  if (at >= 0) return at;
  const next = stages.findIndex((s) => s.state === "todo");
  return next >= 0 ? next : stages.length - 1;
}

export function Stepper({ stages }: { stages: Stage[] }) {
  const at = currentIndex(stages);
  return (
    <ol className="ox-steps" aria-label="Order progress">
      {stages.map(({ name, state }, index) => (
        <li
          key={name}
          className={`ox-step ox-step--${state}`}
          aria-current={index === at ? "step" : undefined}
        >
          <span className="ox-step__dot" aria-hidden="true">
            <StepDot state={state} index={index} />
          </span>
          <span className="ox-step__name">{name}</span>
        </li>
      ))}
    </ol>
  );
}

/** The stages as a bar with the current one named: a phone has no room for the stepper's
 * labels. */
export function PhoneSteps({ stages }: { stages: Stage[] }) {
  const at = currentIndex(stages);
  return (
    <div
      className="ox-phone-steps"
      role="group"
      aria-label={`Step ${at + 1} of ${stages.length}: ${stages[at]?.name ?? ""}`}
    >
      <span className="ox-phone-steps__bar" aria-hidden="true">
        {stages.map(({ name, state }) => (
          <span key={name} className={`ox-phone-steps__seg ox-step--${state}`} />
        ))}
      </span>
      <span>
        {`Step ${at + 1} of ${stages.length} ·`} <strong>{stages[at]?.name}</strong>
      </span>
    </div>
  );
}
