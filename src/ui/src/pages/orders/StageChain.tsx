import { Tip } from "../../components/ui/Tip";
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

type Size = "row" | "page";

const DASHES =
  "[background:repeating-linear-gradient(90deg,var(--color-divider)_0_2px,transparent_2px_4px)]";
const LONG_DASHES =
  "[background:repeating-linear-gradient(90deg,var(--color-divider)_0_3px,transparent_3px_6px)]";
const DONE_LINK = "[background:color-mix(in_srgb,var(--color-accent-2)_70%,transparent)]";

const CHAIN: Record<Size, string> = {
  row: "items-center p-0",
  page: "items-start px-0 py-2",
};
const STEP: Record<Size, string> = {
  row: "items-center",
  page: "relative min-w-0 flex-1 flex-col items-center gap-[6px]",
};
const LINK: Record<Size, [todo: string, done: string]> = {
  row: [`mx-[2px] my-0 h-[1px] w-[9px] ${DASHES}`, `mx-[2px] my-0 h-[1.5px] w-[9px] ${DONE_LINK}`],
  page: [
    `absolute top-[15px] right-[50%] m-0 h-[1px] w-full phone:top-[12.5px] ${LONG_DASHES}`,
    `absolute top-[14.5px] right-[50%] m-0 h-[2px] w-full phone:top-[12px] ${DONE_LINK}`,
  ],
};
const NODE: Record<Size, string> = {
  row: "h-[22px] w-[22px] [&>svg]:h-[12px] [&>svg]:w-[12px]",
  page: "z-[1] h-[31px] w-[31px] phone:h-[26px] phone:w-[26px] [&>svg]:h-[15px] [&>svg]:w-[15px]",
};
const NODE_STATE: Record<Shown, string> = {
  done: "border border-[color-mix(in_srgb,var(--color-accent-2)_45%,transparent)] bg-[color-mix(in_srgb,var(--color-accent-2)_15%,var(--color-bg))] text-accent-2-800",
  now: "border border-accent bg-accent text-bg animate-[stage-chain-glow_1.5s_ease-in-out_infinite] motion-reduce:[animation-duration:3s]",
  // Dashed: the step hasn't happened yet, someone else is on it.
  wait: "[border:1.5px_dashed_var(--color-accent)] bg-[color-mix(in_srgb,var(--color-accent)_8%,var(--color-bg))] text-accent-700",
  warn: "border border-warning bg-[color-mix(in_srgb,var(--color-warning)_22%,var(--color-bg))] text-warning-ink",
  todo: "border border-divider bg-bg text-ink-faint",
  skipped: "border border-dashed border-divider bg-bg text-ink-faint",
};
const TIP_STATE: Record<Shown, string> = {
  done: "text-accent-2-800",
  now: "text-accent-700",
  wait: "text-accent-700",
  warn: "text-warning-ink",
  todo: "text-ink-soft",
  skipped: "text-ink-soft",
};
const NAME: Record<Shown, string> = {
  done: "text-text",
  now: "font-bold text-text",
  wait: "font-bold text-text",
  warn: "font-bold text-text",
  todo: "text-ink-soft",
  skipped: "text-ink-soft",
};
const BADGE =
  "absolute right-[-4px] grid place-items-center rounded-[50%] [border:1.5px_solid_var(--color-bg)] text-2xs [font-weight:800] [&_svg]:h-[7px] [&_svg]:w-[7px]";

function shownState(stage: Stage, current: boolean, waiting: boolean): Shown {
  return current && stage.state === "now" && waiting ? "wait" : stage.state;
}

function detailOf(stage: Stage): string | null {
  const parts = [stage.note, stage.at ? monthDay(stage.at) : null].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

const BADGE_BOX: Record<Size | "wide", string> = {
  row: "bottom-[-3px] h-[11px] w-[11px]",
  page: "bottom-[-3px] h-[13px] w-[13px]",
  wide: "top-[-4px] h-[13px] w-[13px]",
};

function Badge({ state, size }: { state: Shown; size: Size | "wide" }) {
  const box = BADGE_BOX[size];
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

function StageTip({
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
    <Tip
      className={`pointer-events-none absolute top-[calc(100%+10px)] z-30 hidden w-[250px] gap-[5px] group-hover:grid group-focus:grid ${end ? "right-[-8px] left-auto" : "left-[-8px]"}`}
      id={id}
    >
      <span className="flex items-baseline justify-between gap-[8px]">
        <strong className="text-sm">{stage.name}</strong>
        <span className={`text-xs font-semibold whitespace-nowrap ${TIP_STATE[state]}`}>
          {STATE_WORD[state]}
        </span>
      </span>
      <span className="text-ink-muted">{ABOUT[stage.name] ?? ""}</span>
      {detail && (
        <span className="pt-[5px] font-medium [border-top:1px_solid_var(--color-divider)]">
          {detail}
        </span>
      )}
    </Tip>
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
              <StageTip
                id={tipId}
                stage={stage}
                state={state}
                detail={detailOf(stage)}
                end={index >= stages.length / 2}
              />
            </span>
            {size === "page" && (
              <span
                className={`stage-chain__name text-sm whitespace-nowrap phone:hidden ${NAME[state]}`}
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

const WIDE_LINK = "mx-[2px] my-0 h-0 min-w-[3px] flex-1";
const WIDE_NODE: Record<Shown, string> = {
  done: "size-[24px] [&>svg]:size-[13px]",
  now: "size-[28px] [&>svg]:size-[15px]",
  wait: "size-[28px] [&>svg]:size-[13px]",
  warn: "size-[28px] [&>svg]:size-[13px]",
  todo: "size-[24px] [&>svg]:size-[13px]",
  skipped: "size-[24px] [&>svg]:size-[13px]",
};

/** The phone list's chain, across the width it is given: a picture only, since the whole card is
 * one link that opens the order, whose own chain has the cards. */
export function WideStageChain({ stages, waiting }: { stages: Stage[]; waiting: boolean }) {
  const at = currentStage(stages);
  return (
    <span className="flex h-[28px] items-center" aria-hidden="true">
      {stages.map((stage, index) => {
        const state = shownState(stage, index === at, waiting);
        const previous = stages[index - 1];
        return (
          <span
            key={stage.name}
            className={`stage-chain__step--${state} flex items-center ${previous ? "flex-1" : "flex-none"}`}
          >
            {previous && (
              <span
                className={`${WIDE_LINK} ${previous.state === "done" ? "[border-top:2px_solid_color-mix(in_srgb,var(--color-accent-2)_70%,transparent)]" : "[border-top:1.5px_dashed_var(--color-divider)]"}`}
              />
            )}
            <span
              className={`relative grid flex-none place-items-center rounded-[50%] ${WIDE_NODE[state]} ${NODE_STATE[state]}`}
            >
              {ICON[stage.name] ?? <CircleIcon weight="bold" />}
              <Badge state={state} size="wide" />
            </span>
          </span>
        );
      })}
    </span>
  );
}
