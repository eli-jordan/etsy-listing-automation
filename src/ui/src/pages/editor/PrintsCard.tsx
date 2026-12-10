import { listingDesignThumbnailUrl } from "../../api/listings";
import { refName } from "../../media";
import type { DesignMap } from "../../types";
import {
  canHaveOwnDesign,
  cap,
  clothFor,
  resolve,
  toneLabel,
  wouldPrintAutomatically,
  type Tone,
} from "./artwork";
import { EmptyThumb } from "../../components/ui/EmptyState";

interface Props {
  colour: string;
  enabled: boolean;
  design: DesignMap;
  profile: string;
  tones: Readonly<Record<string, Tone>>;
  swatch: string | undefined;
  onChooseSlot: (tone: Tone) => void;
  onPickColour: () => void;
  onUseAutomatic: () => void;
}

type Resolution = ReturnType<typeof resolve>;

interface Explained {
  name: string;
  colour: string;
  profile: string;
  design: DesignMap;
  tones: Readonly<Record<string, Tone>>;
}

function explain(resolution: Resolution, facts: Explained): { title: string; why: string } {
  const { name, colour, profile } = facts;
  switch (resolution.kind) {
    case "unclassified":
      return {
        title: `${name} can’t pick a design yet`,
        why: `The ${profile} garment profile doesn’t say whether ${colour} is a light or dark shirt. Mark it in garment-profiles/${profile}.yaml — this listing can’t decide it.`,
      };
    case "slot-empty":
      return {
        title: `${name} has nothing to print`,
        why: `It’s a ${resolution.tone} shirt, and no design for ${toneLabel(resolution.tone)} is chosen yet.`,
      };
    case "no-design":
      return { title: `${name} has nothing to print`, why: "Choose a design above." };
    case "resolved":
      return {
        title: `${name} prints ${refName(resolution.ref)}`,
        why: resolvedWhy(resolution, facts),
      };
  }
}

function resolvedWhy(
  resolution: Extract<Resolution, { kind: "resolved" }>,
  facts: Explained,
): string {
  const { name, colour, profile, design, tones } = facts;
  if (resolution.source === "default") return "Automatic: the one design for all shirts.";
  if (resolution.source === "colour") {
    return `Its own design, for ${name} only.${automaticWouldPrint(
      wouldPrintAutomatically(design, colour, tones),
    )}`;
  }
  const slot = resolution.source === "on-light" ? "light" : "dark";
  return `Automatic: the design for ${toneLabel(slot)}, because ${profile} marks ${colour} ${slot}.`;
}

function PrintsActions({
  own,
  emptySlot,
  name,
  onChooseSlot,
  onPickColour,
  onUseAutomatic,
}: {
  own: boolean;
  emptySlot: Tone | null;
  name: string;
  onChooseSlot: (tone: Tone) => void;
  onPickColour: () => void;
  onUseAutomatic: () => void;
}) {
  if (own) {
    return (
      <>
        <button
          type="button"
          className="btn btn-secondary btn-sm color-prints__btn"
          onClick={onPickColour}
        >
          Change
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm color-prints__btn"
          onClick={onUseAutomatic}
        >
          Use automatic design
        </button>
      </>
    );
  }
  if (emptySlot !== null) {
    return (
      <>
        <button
          type="button"
          className="btn btn-primary btn-sm color-prints__btn"
          onClick={() => onChooseSlot(emptySlot)}
        >
          Choose design for {toneLabel(emptySlot)}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm color-prints__btn"
          onClick={onPickColour}
        >
          Select different design for {name}
        </button>
      </>
    );
  }
  return (
    <button
      type="button"
      className="btn btn-secondary btn-sm color-prints__btn"
      onClick={onPickColour}
    >
      Select different design
    </button>
  );
}

function slotNote(source: "on-light" | "on-dark"): string {
  return `, the design for ${toneLabel(source === "on-light" ? "light" : "dark")}`;
}

export function PrintsCard({
  colour,
  enabled,
  design,
  profile,
  tones,
  swatch,
  onChooseSlot,
  onPickColour,
  onUseAutomatic,
}: Props) {
  const name = cap(colour);
  if (!enabled) {
    return (
      <p className="variants-preview__hint phone:-order-1 phone:-mt-2 phone-landscape:hidden">
        {name} isn’t sold on this listing. Switch it on to choose what it prints.
      </p>
    );
  }

  const resolution = resolve(design, colour, tones);
  const { title, why } = explain(resolution, { name, colour, profile, design, tones });

  const file = resolution.kind === "resolved" ? resolution.ref : null;
  const own = resolution.kind === "resolved" && resolution.source === "colour";
  return (
    <div
      className={`color-prints ${resolution.kind === "unclassified" ? "color-prints--blocked" : ""} phone-landscape:flex-none phone-landscape:flex-wrap phone-landscape:gap-2 phone-landscape:p-2`}
    >
      {file !== null ? (
        <span
          className="color-prints__thumb phone-landscape:size-[40px]"
          style={{ background: clothFor(colour, swatch, design, tones) }}
        >
          <img src={listingDesignThumbnailUrl(refName(file))} alt="" />
        </span>
      ) : (
        <EmptyThumb className="color-prints__thumb phone-landscape:size-[40px]" />
      )}
      <div className="flex-1 min-w-0">
        <div className="font-bold text-md">{title}</div>
        <div className="text-sm leading-[1.45] text-ink-muted max-w-[62ch]">{why}</div>
        {file !== null && (
          <div className="mt-[4px] text-xs text-ink-soft">
            Listing Images and Printify use this same file.
          </div>
        )}
      </div>
      {resolution.kind !== "unclassified" && canHaveOwnDesign(design) && (
        <div className="flex flex-col items-stretch gap-[6px] flex-none phone-landscape:[&_.color-prints\_\_btn]:min-h-[36px] phone-landscape:[.layout--variants_&]:flex-row phone-landscape:[.layout--variants_&]:flex-wrap phone-landscape:[.layout--variants_&]:[flex-basis:100%]">
          <PrintsActions
            own={own}
            emptySlot={resolution.kind === "slot-empty" ? resolution.tone : null}
            name={name}
            onChooseSlot={onChooseSlot}
            onPickColour={onPickColour}
            onUseAutomatic={onUseAutomatic}
          />
        </div>
      )}
    </div>
  );
}

function automaticWouldPrint(fallback: ReturnType<typeof resolve>): string {
  if (fallback.kind !== "resolved") return "";
  const slot =
    fallback.source === "default" || fallback.source === "colour" ? "" : slotNote(fallback.source);
  return ` Back on automatic it would print ${refName(fallback.ref)}${slot}.`;
}
