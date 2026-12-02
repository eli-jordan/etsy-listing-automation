import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { Link } from "react-router-dom";
import type { OrderPage } from "../../api/orders";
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
    <div className="ox-headrow">
      <Link to="/orders" className="back-crumb">
        <ArrowLeftIcon aria-hidden="true" />
        Custom orders
      </Link>
      <div className="page-head ox-head">
        <h1 className="page-head__title co-num">#{order.receipt}</h1>
        <OrderStatusTag status={order.status} label={presentation.label} />
        <span className="page-head__meta">{facts.join(" · ")}</span>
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
