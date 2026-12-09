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

type Size = "row" | "page" | "compact";

const DASHES =
  "[background:repeating-linear-gradient(90deg,var(--color-divider)_0_2px,transparent_2px_4px)]";
const LONG_DASHES =
  "[background:repeating-linear-gradient(90deg,var(--color-divider)_0_3px,transparent_3px_6px)]";
const DONE_LINK = "[background:color-mix(in_srgb,var(--color-accent-2)_70%,transparent)]";

const CHAIN: Record<Size, string> = {
  row: "items-center p-0",
  compact: "items-center p-0",
  page: "items-start px-0 py-2",
};
const STEP: Record<Size, string> = {
  row: "items-center",
  compact: "items-center",
  page: "relative min-w-0 flex-1 flex-col items-center gap-[6px]",
};
const LINK: Record<Size, [todo: string, done: string]> = {
  row: [`mx-[2px] my-0 h-[1px] w-[9px] ${DASHES}`, `mx-[2px] my-0 h-[1.5px] w-[9px] ${DONE_LINK}`],
  compact: [
    `mx-[1px] my-0 h-[1px] w-[5px] ${DASHES}`,
    `mx-[1px] my-0 h-[1.5px] w-[5px] ${DONE_LINK}`,
  ],
  page: [
    `absolute top-[15px] right-[50%] m-0 h-[1px] w-full phone:top-[12.5px] ${LONG_DASHES}`,
    `absolute top-[14.5px] right-[50%] m-0 h-[2px] w-full phone:top-[12px] ${DONE_LINK}`,
  ],
};
const NODE: Record<Size, string> = {
  row: "h-[22px] w-[22px] [&>svg]:h-[12px] [&>svg]:w-[12px]",
  compact: "h-[19px] w-[19px] [&>svg]:h-[10.5px] [&>svg]:w-[10.5px]",
  page: "z-[1] h-[31px] w-[31px] phone:h-[26px] phone:w-[26px] [&>svg]:h-[15px] [&>svg]:w-[15px]",
};
const NODE_STATE: Record<Shown, string> = {
  done: "border border-[color-mix(in_srgb,var(--color-accent-2)_45%,transparent)] bg-[color-mix(in_srgb,var(--color-accent-2)_15%,var(--color-bg))] text-accent-2-800",
  now: "border border-accent bg-accent text-bg animate-[stage-chain-glow_1.5s_ease-in-out_infinite] motion-reduce:[animation-duration:3s]",
  // Dashed: the step hasn't happened yet, someone else is on it.
  wait: "[border:1.5px_dashed_var(--color-accent)] bg-[color-mix(in_srgb,var(--color-accent)_8%,var(--color-bg))] text-accent-700",
  warn: "border border-warning bg-[color-mix(in_srgb,var(--color-warning)_22%,var(--color-bg))] text-warning-ink",
  todo: "border border-divider bg-bg text-ink-32",
  skipped: "border border-dashed border-divider bg-bg text-ink-32",
};
const TIP_STATE: Record<Shown, string> = {
  done: "text-accent-2-800",
  now: "text-accent-700",
  wait: "text-accent-700",
  warn: "text-warning-ink",
  todo: "text-ink-55",
  skipped: "text-ink-55",
};
const NAME: Record<Shown, string> = {
  done: "text-text",
  now: "font-bold text-text",
  wait: "font-bold text-text",
  warn: "font-bold text-text",
  todo: "text-ink-55",
  skipped: "text-ink-55",
};
const BADGE =
  "absolute right-[-4px] bottom-[-3px] grid place-items-center rounded-[50%] [border:1.5px_solid_var(--color-bg)] text-[8px] [font-weight:800] [&_svg]:h-[7px] [&_svg]:w-[7px]";

function shownState(stage: Stage, current: boolean, waiting: boolean): Shown {
  return current && stage.state === "now" && waiting ? "wait" : stage.state;
}

function detailOf(stage: Stage): string | null {
  const parts = [stage.note, stage.at ? monthDay(stage.at) : null].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function Badge({ state, size }: { state: Shown; size: Size }) {
  const box = size === "page" ? "h-[13px] w-[13px]" : "h-[11px] w-[11px]";
  if (state === "warn")
    return <span className={`${BADGE} ${box} bg-warning text-warning-ink`}>!</span>;
  if (state === "skipped")
    return (
      <span className={`${BADGE} ${box} bg-neutral-400 text-bg`}>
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
    // The hover card, built like AI Mode's: under the node, opening towards the chain's middle.
    // Not visibility: a hidden card still widens its table cell.
    <span
      className={`pointer-events-none absolute top-[calc(100%+10px)] z-30 hidden w-[250px] gap-[5px] rounded-sm border border-divider bg-neutral-100 px-[12px] py-[10px] text-left text-[11.5px] leading-[1.4] font-normal whitespace-normal text-text [box-shadow:var(--shadow-md)] group-hover:grid group-focus:grid ${end ? "right-[-8px] left-auto" : "left-[-8px]"}`}
      id={id}
      role="tooltip"
    >
      <span className="flex items-baseline justify-between gap-[8px]">
        <strong className="text-[12.5px]">{stage.name}</strong>
        <span className={`text-[11px] font-semibold whitespace-nowrap ${TIP_STATE[state]}`}>
          {STATE_WORD[state]}
        </span>
      </span>
      <span className="text-ink-70">{ABOUT[stage.name] ?? ""}</span>
      {detail && (
        <span className="pt-[5px] font-medium [border-top:1px_solid_var(--color-divider)]">
          {detail}
        </span>
      )}
    </span>
  );
}

function linkClass(previous: Stage | undefined, size: Size): string | null {
  if (!previous) return null;
  return LINK[size][previous.state === "done" ? 1 : 0];
}

function nodeClass(state: Shown, size: Size): string {
  return `stage-chain__node group relative grid hover:z-30 focus:z-30 focus-visible:[outline:2px_solid_var(--color-accent)] focus-visible:outline-offset-2 flex-none place-items-center rounded-[50%] ${NODE[size]} ${NODE_STATE[state]}`;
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
    <ol
      className={`m-0 flex list-none flex-wrap gap-y-[4px] ${CHAIN[size]}`}
      aria-label="Order progress"
    >
      {stages.map((stage, index) => {
        const state = shownState(stage, index === at, waiting);
        const link = linkClass(stages[index - 1], size);
        const tipId = `${idBase}-${index}`;
        return (
          <li
            key={stage.name}
            className={`stage-chain__step--${state} flex ${STEP[size]}`}
            aria-current={index === at ? "step" : undefined}
          >
            {link && <span className={link} aria-hidden="true" />}
            <span
              className={nodeClass(state, size)}
              tabIndex={0}
              aria-label={`${stage.name}: ${STATE_WORD[state]}`}
              aria-describedby={tipId}
            >
              {ICON[stage.name] ?? <CircleIcon weight="bold" />}
              <Badge state={state} size={size} />
              <Tip
                id={tipId}
                stage={stage}
                state={state}
                detail={detailOf(stage)}
                end={index >= stages.length / 2}
              />
            </span>
            {size === "page" && (
              <span
                className={`stage-chain__name text-[12px] whitespace-nowrap phone:hidden ${NAME[state]}`}
              >
                {stage.name}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** The phone list's chain: a picture only, since the whole row is one button that opens the
 * order, whose own chain has the cards. */
export function CompactStageChain({ stages, waiting }: { stages: Stage[]; waiting: boolean }) {
  const at = currentStage(stages);
  return (
    <span
      className={`m-0 flex list-none flex-wrap gap-y-[4px] ${CHAIN.compact}`}
      aria-hidden="true"
    >
      {stages.map((stage, index) => {
        const state = shownState(stage, index === at, waiting);
        const link = linkClass(stages[index - 1], "compact");
        return (
          <span key={stage.name} className={`stage-chain__step--${state} flex ${STEP.compact}`}>
            {link && <span className={link} />}
            <span className={nodeClass(state, "compact")}>
              {ICON[stage.name] ?? <CircleIcon weight="bold" />}
              <Badge state={state} size="compact" />
            </span>
          </span>
        );
      })}
    </span>
  );
}
