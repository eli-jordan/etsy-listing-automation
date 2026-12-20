import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { LockIcon } from "@phosphor-icons/react/dist/csr/Lock";
import { useId } from "react";
import { ColourSwatch } from "../ColourSwatch";

/**
 * One mockup image's colour on a phone: a round swatch per colour the listing sells, as the
 * Variants rail draws them (seller review 5), the picked one ringed and named beside the label.
 * The image page recolours its image with it, and the add screen picks the colour to add. A
 * colour in `taken` already has its own image from the template, so it can't be picked: the
 * gallery holds one image per template and colour. A `locked` picker, a colour swatch's, shows
 * its one colour.
 */
export function ColourPicker({
  colours,
  value,
  locked = false,
  taken,
  swatches,
  onPick,
}: {
  colours: readonly string[];
  value: string | null;
  locked?: boolean;
  taken: readonly string[];
  /** Each colour's swatch hex, from the garment's preview template (`useShirtColours`). */
  swatches: Readonly<Record<string, string>>;
  onPick: (colour: string) => void;
}) {
  const id = useId();
  const shown = locked && value !== null ? [value] : colours;
  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-baseline gap-2">
        <span id={id} className="font-semibold">
          Colour
        </span>
        {value !== null && <span className="text-ink-soft">{value}</span>}
      </span>
      <div className="flex flex-wrap gap-[2px]" role="radiogroup" aria-labelledby={id}>
        {shown.map((colour) => {
          const on = colour === value;
          const used = !on && taken.includes(colour);
          return (
            <ColourSwatch
              key={colour}
              role="radio"
              aria-checked={on}
              aria-label={used ? `${colour}, already in the gallery` : colour}
              shade={swatches[colour]}
              ringed={on}
              dim={used}
              disabled={used || locked}
              {...badgeOf(locked, used)}
              onClick={() => {
                if (!on) onPick(colour);
              }}
            />
          );
        })}
      </div>
      {locked && value !== null && <p className="hint m-0">{`A colour swatch stays ${value}`}</p>}
    </div>
  );
}

/** A lock on a swatch photo's one colour; a picture on a colour already in the gallery. */
function badgeOf(locked: boolean, used: boolean) {
  if (locked) return { badge: { icon: <LockIcon weight="bold" />, tone: "accent" as const } };
  if (used) return { badge: { icon: <ImageIcon weight="bold" />, tone: "muted" as const } };
  return {};
}
