import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { MinusIcon } from "@phosphor-icons/react/dist/csr/Minus";
import type { FollowUpStep } from "../../api/followUps";
import { stepNote } from "./followUpText";

const STATE_TEXT: Record<FollowUpStep["state"], string> = {
  done: "done",
  now: "to do now",
  skipped: "not sent",
  todo: "later",
};

const SHORT: Record<FollowUpStep["kind"], string> = {
  shipped: "Shipped",
  delivered: "Check-in",
  "review-request": "Review",
};

/** The three messages in order, each with what became of it. */
export function Steps({ steps }: { steps: FollowUpStep[] }) {
  return (
    <ol className="fu-steps" aria-label="Messages">
      {steps.map((step) => (
        <li
          key={step.kind}
          className={`fu-step fu-step--${step.state}`}
          aria-label={`${step.title}: ${STATE_TEXT[step.state]}, ${stepNote(step)}`}
        >
          <span className="fu-step__dot" aria-hidden="true">
            {step.state === "done" && <CheckIcon weight="bold" />}
            {step.state === "skipped" && <MinusIcon weight="bold" />}
          </span>
          <span className="fu-step__text" aria-hidden="true">
            <span className="fu-step__title">{SHORT[step.kind]}</span>
            <span className="fu-step__note">{stepNote(step)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
