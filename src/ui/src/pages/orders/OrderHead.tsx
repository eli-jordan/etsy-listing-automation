import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import type { OrderPage, OrderTone } from "../../api/orders";
import { OrderStatusTag } from "./OrderStatusTag";
import { buyerName, monthDay } from "./orderText";

export function OrderHead({ page }: { page: OrderPage }) {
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
      tone={presentation.tone}
      label={presentation.label}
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
  children,
}: {
  receipt: number;
  tone: OrderTone;
  label: string;
  facts: string[];
  children?: ReactNode;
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
        {children}
      </div>
    </div>
  );
}

type StepState = "done" | "now" | "warn" | "todo";

function stepState(index: number, page: OrderPage): StepState {
  const { stage, stage_warning } = page.presentation;
  const delivered = page.order.status === "shipped" || page.order.status === "closed";
  if (index < stage || (delivered && index === stage)) return "done";
  if (index > stage) return "todo";
  return stage_warning ? "warn" : "now";
}

function StepDot({ state, index }: { state: StepState; index: number }) {
  if (state === "done") return <CheckIcon weight="bold" size={10} />;
  return <>{state === "warn" ? "!" : index + 1}</>;
}

export function Stepper({ page }: { page: OrderPage }) {
  return (
    <ol className="ox-steps" aria-label="Order progress">
      {page.stages.map((name, index) => {
        const state = stepState(index, page);
        return (
          <li
            key={name}
            className={`ox-step ox-step--${state}`}
            aria-current={index === page.presentation.stage ? "step" : undefined}
          >
            <span className="ox-step__dot" aria-hidden="true">
              <StepDot state={state} index={index} />
            </span>
            <span className="ox-step__name">{name}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** The stages as a bar with the current one named: a phone has no room for the stepper's
 * labels. */
export function PhoneSteps({ page }: { page: OrderPage }) {
  const { stages, presentation } = page;
  const at = presentation.stage;
  return (
    <div
      className="ox-phone-steps"
      role="group"
      aria-label={`Step ${at + 1} of ${stages.length}: ${stages[at]}`}
    >
      <span className="ox-phone-steps__bar" aria-hidden="true">
        {stages.map((name, index) => (
          <span key={name} className={`ox-phone-steps__seg ox-step--${stepState(index, page)}`} />
        ))}
      </span>
      <span>
        {`Step ${at + 1} of ${stages.length} ·`} <strong>{stages[at]}</strong>
      </span>
    </div>
  );
}
