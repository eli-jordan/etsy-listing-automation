import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { useId } from "react";
import { Chip } from "../../../components/ui/Chip";

/** The picked chip, outlined and ✓, as the phone draws a chip that is on (seller review). */
const PICKED =
  "aria-checked:border-accent! aria-checked:bg-accent-100! aria-checked:font-semibold aria-checked:text-text!";

/**
 * One mockup image's colour on a phone: a chip per colour the listing sells, one picked. The image
 * page recolours its image with it, and the add screen picks the colour to add. A colour in
 * `taken` already has its own image from the template, so it can't be picked: the gallery holds
 * one image per template and colour.
 */
export function ColourPicker({
  colours,
  value,
  taken,
  onPick,
}: {
  colours: readonly string[];
  value: string | null;
  taken: readonly string[];
  onPick: (colour: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <span id={id} className="font-semibold">
        Colour
      </span>
      <div className="chips" role="radiogroup" aria-labelledby={id}>
        {colours.map((colour) => {
          const on = colour === value;
          const used = !on && taken.includes(colour);
          return (
            <Chip
              key={colour}
              role="radio"
              on={on}
              disabled={used}
              className={PICKED}
              {...(used ? { ariaLabel: `${colour}, already in the gallery` } : {})}
              onClick={() => {
                if (!on) onPick(colour);
              }}
            >
              {colour}
              {on && <CheckIcon weight="bold" aria-hidden="true" />}
              {used && (
                <span className="text-xs font-normal text-ink-soft" aria-hidden="true">
                  in gallery
                </span>
              )}
            </Chip>
          );
        })}
      </div>
    </div>
  );
}
