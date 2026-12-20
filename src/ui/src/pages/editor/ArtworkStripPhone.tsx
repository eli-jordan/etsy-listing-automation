import { CircleHalfIcon } from "@phosphor-icons/react/dist/csr/CircleHalf";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { type ReactNode, useId, useState } from "react";
import { listingDesignPreviewUrl } from "../../api/listings";
import { ErrorText } from "../../components/ui/ErrorText";
import { Spinner } from "../../components/ui/Spinner";
import { Switch } from "../../components/ui/Switch";
import { refName } from "../../media";
import { KICKER, PANEL } from "../../phone/GlassDetail";
import type { DesignMap, ListingDesignSummary } from "../../types";
import { ArtworkPicker, DesignTile } from "./ArtworkPicker";
import { cap, listNames, slotFile, TILE, toneLabel, type SlotTarget, type Tone } from "./artwork";
import { shirtFor, useShirtColours } from "./shirtColours";

/* The artwork strip laid out for the phone's Design section (spec R6, interactions *Design*,
   plan PR 6). `ArtworkStrip` keeps the state and the edits; this only draws them. */

const TONES = ["light", "dark"] as const;
const ONE: SlotTarget = { kind: "one" };

export interface PhoneStripProps {
  design: DesignMap;
  colours: readonly string[];
  garmentProfile: string;
  split: boolean;
  /** The colours each slot prints on (`slotUsers`). */
  users: Record<Tone, string[]>;
  open: SlotTarget | null;
  library: readonly ListingDesignSummary[];
  /** The file uploading into `target`, or `null`. */
  uploading: (target: SlotTarget) => string | null;
  failed: string | null;
  /** The finder's line under the picker's title. */
  hint: (target: SlotTarget) => string;
  onOpen: (target: SlotTarget | null) => void;
  onPick: (target: SlotTarget, ref: string) => void;
  onUpload: (target: SlotTarget, file: File) => void;
  onSplit: () => void;
  /** Colours with their own design, and the dialog that asks which file to keep. */
  own: ReactNode;
  dialog: ReactNode;
}

export function PhoneArtworkStrip(props: PhoneStripProps) {
  const { design, colours, garmentProfile, split, users, open, onOpen } = props;
  const { tones, swatches } = useShirtColours(garmentProfile, colours);
  const switchLabel = useId();

  /** A colour's cloth: its swatch, or its shade's tile until the swatches load. */
  const clothOf = (colour: string | null, tone: Tone | null): string => {
    const swatch = colour === null ? undefined : swatches[colour];
    if (swatch !== undefined) return swatch;
    const shade = tone ?? (colour === null ? undefined : tones[colour]);
    return shade === undefined ? TILE.neutral : TILE[shade];
  };
  /** The shirt a slot's design is shown on: the hardest of its colours to read on. */
  const shirtOf = (target: SlotTarget): { name: string | null; cloth: string } => {
    // One design is checked on a dark shirt when any is on sale, as the prototype's picker does.
    const anyDark: Tone = users.dark.length > 0 ? "dark" : "light";
    const tone = target.kind === "slot" ? target.tone : anyDark;
    const name = shirtFor(tone, users[tone], swatches);
    return { name, cloth: clothOf(name, tone) };
  };

  const shades = new Set(colours.map((c) => tones[c]).filter((t) => t !== undefined));
  const picker = open === null ? null : shirtOf(open);

  return (
    <div className="design-strip flex flex-col gap-3">
      {props.own}
      {split ? (
        TONES.map((tone) => (
          <PhoneSlot
            key={tone}
            {...props}
            tone={tone}
            cloth={shirtOf({ kind: "slot", tone }).cloth}
            colourOf={(c) => clothOf(c, tone)}
          />
        ))
      ) : (
        <OneDesign {...props} clothOf={clothOf} bothShades={shades.size > 1} />
      )}
      <div className={PANEL}>
        <div className="flex items-center gap-3">
          <CircleHalfIcon
            size={22}
            weight={split ? "fill" : "regular"}
            className="flex-none"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <span id={switchLabel} className="block font-semibold">
              Different designs on light &amp; dark shirts
            </span>
            <span className="block text-sm text-ink-muted">
              {split
                ? "Each colour prints its shade's design"
                : `For a design that needs a light version: ${users.light.length} light and ${users.dark.length} dark colours on sale`}
            </span>
          </div>
          <Switch checked={split} onChange={props.onSplit} labelledBy={switchLabel} />
        </div>
      </div>
      {props.failed !== null && <ErrorText>{props.failed}</ErrorText>}
      {open !== null && picker !== null && (
        <ArtworkPicker
          title={`Design for ${open.kind === "one" ? "all shirts" : toneLabel(open.tone)}`}
          hint={props.hint(open)}
          cloth={picker.cloth}
          clothName={picker.name === null ? null : cap(picker.name)}
          current={slotFile(design, open)}
          library={props.library}
          onPick={(ref) => props.onPick(open, ref)}
          onClose={() => onOpen(null)}
          onUpload={(file) => {
            onOpen(null);
            props.onUpload(open, file);
          }}
        />
      )}
      {props.dialog}
    </div>
  );
}

/** The design's preview (1200px), not its 160px thumbnail: the one-design tile spans the phone,
 * and a phone's screen draws it at two or three times its CSS size. */
function artworkOf(file: string | null): string | null {
  return file === null ? null : listingDesignPreviewUrl(refName(file));
}

/** A slot's file name, the upload under way, or what to do while it is empty. */
function FileName({
  file,
  uploading,
  empty,
}: {
  file: string | null;
  uploading: string | null;
  empty: string;
}) {
  if (uploading !== null) {
    return (
      <b className="block truncate" role="status">
        {`Uploading ${uploading}…`}
      </b>
    );
  }
  if (file === null) return <span className="block truncate text-ink-soft italic">{empty}</span>;
  return <b className="block truncate">{refName(file)}</b>;
}

function ChangeButton({
  file,
  label,
  onClick,
}: {
  file: string | null;
  label: string;
  onClick: () => void;
}) {
  const verb = file === null ? "Choose" : "Change";
  return (
    <button
      type="button"
      className="btn btn-secondary btn-sm flex-none"
      aria-label={`${verb} design for ${label}`}
      onClick={onClick}
    >
      {verb}
    </button>
  );
}

/** One design for every shirt, big on the colour whose chip was tapped, so the seller can
 * check it reads on each. */
function OneDesign({
  design,
  colours,
  uploading,
  onOpen,
  clothOf,
  bothShades,
}: PhoneStripProps & {
  clothOf: (colour: string | null, tone: Tone | null) => string;
  bothShades: boolean;
}) {
  const [seen, setSeen] = useState<string | null>(null);
  const shown = seen !== null && colours.includes(seen) ? seen : (colours[0] ?? null);
  const file = slotFile(design, ONE);
  const loading = uploading(ONE);
  return (
    <section className={PANEL} aria-label="For all shirts">
      {/* Upright the tile spans the phone; sideways it would be taller than the screen. */}
      <span className="relative block w-full max-w-[420px] self-center phone-landscape:max-w-[240px]">
        <DesignTile
          cloth={clothOf(shown, null)}
          src={loading === null ? artworkOf(file) : null}
          className="aspect-square w-full rounded-[18px]"
        />
        {loading !== null && <Spinner size={28} className="absolute inset-0 m-auto" />}
      </span>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <span className={KICKER}>One design · every shirt</span>
          <FileName file={file} uploading={loading} empty="No design selected" />
        </div>
        <ChangeButton file={file} label="all shirts" onClick={() => onOpen(ONE)} />
      </div>
      {shown !== null && (
        <>
          <p className="m-0 text-sm text-ink-muted">{`See it on ${cap(shown)}`}</p>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Shirt colours">
            {colours.map((colour) => (
              <button
                key={colour}
                type="button"
                aria-label={`See it on ${cap(colour)}`}
                aria-pressed={colour === shown}
                className="flex size-[44px] items-center justify-center rounded-[50%] p-0 [border:none] [background:none]"
                onClick={() => setSeen(colour)}
              >
                <span
                  className={`block size-[30px] rounded-[50%] [box-shadow:inset_0_0_0_1px_rgb(0_0_0/14%)] ${colour === shown ? "[outline:2px_solid_var(--color-accent)] outline-offset-2" : ""}`}
                  style={{ background: clothOf(colour, null) }}
                />
              </button>
            ))}
          </div>
        </>
      )}
      {bothShades && (
        <p className="hint m-0 flex gap-2">
          <CircleHalfIcon size={16} className="flex-none" aria-hidden="true" />
          Sold on light and dark shirts. If it is hard to read on one, give that shade its own
          design below.
        </p>
      )}
    </section>
  );
}

/** One shade's design: the colours it prints on, or a flag when colours need it and it is
 * empty. */
function PhoneSlot({
  design,
  users,
  uploading,
  onOpen,
  tone,
  cloth,
  colourOf,
}: PhoneStripProps & { tone: Tone; cloth: string; colourOf: (colour: string) => string }) {
  const target: SlotTarget = { kind: "slot", tone };
  const file = slotFile(design, target);
  const using = users[tone];
  const missing = file === null && using.length > 0;
  const loading = uploading(target);
  const title = `For ${toneLabel(tone)}`;
  return (
    <section
      aria-label={title}
      className={`design-row ${missing ? "design-row--missing" : ""} ${PANEL} ${missing ? "[outline:1.5px_dashed_var(--color-warning)]" : ""}`}
    >
      <div className="flex items-center gap-3">
        <span className="relative flex-none">
          <DesignTile
            cloth={cloth}
            src={loading === null ? artworkOf(file) : null}
            className="size-[88px] rounded-[14px]"
          />
          {loading !== null && <Spinner size={22} className="absolute inset-0 m-auto" />}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
          <span className={KICKER}>{title}</span>
          <FileName file={file} uploading={loading} empty="No design yet" />
          <SlotUsers using={using} missing={missing} colourOf={colourOf} />
        </div>
        <ChangeButton file={file} label={toneLabel(tone)} onClick={() => onOpen(target)} />
      </div>
    </section>
  );
}

/** Under a slot's name: the colours needing it while it is empty, else the colours it prints on. */
function SlotUsers({
  using,
  missing,
  colourOf,
}: {
  using: string[];
  missing: boolean;
  colourOf: (colour: string) => string;
}) {
  if (missing) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-warning-ink">
        <WarningIcon weight="fill" aria-hidden="true" />
        {`${listNames(using)} ${using.length === 1 ? "needs" : "need"} it`}
      </span>
    );
  }
  if (using.length === 0) {
    return (
      <span className="text-xs text-ink-soft italic">Not used — no colour you sell needs it</span>
    );
  }
  return (
    <span className="flex items-center gap-[6px] text-xs text-ink-soft">
      <ul aria-label="Prints on" className="m-0 flex list-none gap-[3px] p-0">
        {using.map((colour) => (
          <li
            key={colour}
            aria-label={cap(colour)}
            className="size-3 rounded-[50%] [box-shadow:inset_0_0_0_1px_rgb(0_0_0/14%)]"
            style={{ background: colourOf(colour) }}
          />
        ))}
      </ul>
      {using.length === 1 ? cap(using[0] ?? "") : `${using.length} colours`}
    </span>
  );
}
