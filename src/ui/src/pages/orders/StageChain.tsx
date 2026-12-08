import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { ChatCircleDotsIcon } from "@phosphor-icons/react/dist/csr/ChatCircleDots";
import { CircleIcon } from "@phosphor-icons/react/dist/csr/Circle";
import { MinusIcon } from "@phosphor-icons/react/dist/csr/Minus";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { PenNibIcon } from "@phosphor-icons/react/dist/csr/PenNib";
import { PrinterIcon } from "@phosphor-icons/react/dist/csr/Printer";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { ThumbsUpIcon } from "@phosphor-icons/react/dist/csr/ThumbsUp";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { useId, type ReactNode } from "react";
import type { Stage } from "../../api/orders";
import { monthDay } from "./orderText";
import { currentStage } from "./stages";

type Shown = Stage["state"] | "wait";

const ICON: Record<string, ReactNode> = {
  Ordered: <ReceiptIcon weight="bold" />,
  Photo: <CameraIcon weight="bold" />,
  Proof: <PenNibIcon weight="bold" />,
  "Buyer approval": <ThumbsUpIcon weight="bold" />,
  Printing: <PrinterIcon weight="bold" />,
  Shipped: <TruckIcon weight="bold" />,
  Delivered: <PackageIcon weight="bold" />,
  "Check-in": <ChatCircleDotsIcon weight="bold" />,
  Review: <StarIcon weight="bold" />,
};

const ABOUT: Record<string, string> = {
  Ordered: "The buyer paid on Etsy.",
  Photo: "The buyer's photo is checked for a clear, usable subject.",
  Proof: "Designs are made from the photo, and you pick one to send.",
  "Buyer approval": "The buyer approves the proof on Etsy or asks for changes.",
  Printing: "Printify prints the approved design and ships it.",
  Shipped: "The parcel is on its way, and the buyer gets the shipped note.",
  Delivered: "The carrier marks the parcel delivered.",
  "Check-in": "After delivery, the buyer is asked how it fits.",
  Review: "If they're happy, the buyer is asked for a review.",
};

const STATE_WORD: Record<Shown, string> = {
  done: "Done",
  now: "Your move",
  wait: "Waiting",
  warn: "Needs a look",
  todo: "Not yet",
  skipped: "Skipped",
};

function shownState(stage: Stage, current: boolean, waiting: boolean): Shown {
  return current && stage.state === "now" && waiting ? "wait" : stage.state;
}

function detailOf(stage: Stage): string | null {
  const parts = [stage.note, stage.at ? monthDay(stage.at) : null].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function Badge({ state }: { state: Shown }) {
  if (state === "warn")
    return <span className="stage-chain__badge stage-chain__badge--warn">!</span>;
  if (state === "skipped")
    return (
      <span className="stage-chain__badge stage-chain__badge--skipped">
        <MinusIcon weight="bold" />
      </span>
    );
  return null;
}

function Tip({
  id,
  stage,
  state,
  detail,
  end,
}: {
  id: string;
  stage: Stage;
  state: Shown;
  detail: string | null;
  end: boolean;
}) {
  return (
    <span
      className={end ? "stage-chain__tip stage-chain__tip--end" : "stage-chain__tip"}
      id={id}
      role="tooltip"
    >
      <span className="stage-chain__tip-head">
        <strong>{stage.name}</strong>
        <span className={`stage-chain__tip-state stage-chain__tip-state--${state}`}>
          {STATE_WORD[state]}
        </span>
      </span>
      <span className="stage-chain__tip-about">{ABOUT[stage.name] ?? ""}</span>
      {detail && <span className="stage-chain__tip-detail">{detail}</span>}
    </span>
  );
}

function linkClass(previous: Stage | undefined): string | null {
  if (!previous) return null;
  return previous.state === "done"
    ? "stage-chain__link stage-chain__link--done"
    : "stage-chain__link";
}

/** An order's stages as linked icons, the current one picked out; each node's hover or focus
 * card says what the stage is, where the order stands with it and what happened. `waiting`
 * draws the current stage as someone else's move; "page" names every stage under its node. */
export function StageChain({
  stages,
  waiting = false,
  size = "row",
}: {
  stages: Stage[];
  waiting?: boolean;
  size?: "row" | "page";
}) {
  const idBase = useId();
  const at = currentStage(stages);
  return (
    <ol className={`stage-chain stage-chain--${size}`} aria-label="Order progress">
      {stages.map((stage, index) => {
        const state = shownState(stage, index === at, waiting);
        const link = linkClass(stages[index - 1]);
        const tipId = `${idBase}-${index}`;
        return (
          <li
            key={stage.name}
            className={`stage-chain__step stage-chain__step--${state}`}
            aria-current={index === at ? "step" : undefined}
          >
            {link && <span className={link} aria-hidden="true" />}
            <span
              className="stage-chain__node"
              tabIndex={0}
              aria-label={`${stage.name}: ${STATE_WORD[state]}`}
              aria-describedby={tipId}
            >
              {ICON[stage.name] ?? <CircleIcon weight="bold" />}
              <Badge state={state} />
              <Tip
                id={tipId}
                stage={stage}
                state={state}
                detail={detailOf(stage)}
                end={index >= stages.length / 2}
              />
            </span>
            {size === "page" && <span className="stage-chain__name">{stage.name}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** A stage's icon, as its node in the chain draws it. */
export function StageIcon({ name }: { name: string }) {
  return <>{ICON[name] ?? <CircleIcon weight="bold" />}</>;
}

/** The phone list's chain: a picture only, since the whole row is one button that opens the
 * order, whose own chain has the cards. */
export function CompactStageChain({ stages, waiting }: { stages: Stage[]; waiting: boolean }) {
  const at = currentStage(stages);
  return (
    <span className="stage-chain stage-chain--compact" aria-hidden="true">
      {stages.map((stage, index) => {
        const state = shownState(stage, index === at, waiting);
        const link = linkClass(stages[index - 1]);
        return (
          <span key={stage.name} className={`stage-chain__step stage-chain__step--${state}`}>
            {link && <span className={link} />}
            <span className="stage-chain__node">
              {ICON[stage.name] ?? <CircleIcon weight="bold" />}
              <Badge state={state} />
            </span>
          </span>
        );
      })}
    </span>
  );
}
