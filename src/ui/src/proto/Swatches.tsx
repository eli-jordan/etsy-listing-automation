import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import type { Tone } from "../pages/editor/artwork";

/** Every shirt colour as a swatch: hover or focus previews it, a click sells it or stops. */
export function Swatches({
  colours,
  enabled,
  tones,
  swatches,
  shown,
  own,
  onPreview,
  onToggle,
}: {
  colours: readonly string[];
  enabled: readonly string[];
  tones: Readonly<Record<string, Tone>>;
  swatches: Readonly<Record<string, string>>;
  shown: string | null;
  own: (colour: string) => boolean;
  onPreview: (colour: string) => void;
  onToggle: (colour: string, next: boolean) => void;
}) {
  return (
    <div className="px-swatches">
      {(["light", "dark"] as const).map((tone) => {
        const list = colours.filter((c) => (tones[c] ?? "light") === tone);
        return (
          <div key={tone} role="group" aria-label={`${tone} shirts`}>
            <h3>
              {tone === "light" ? "Light" : "Dark"} shirts{" "}
              <span>
                {list.filter((c) => enabled.includes(c)).length} of {list.length}
              </span>
            </h3>
            {list.map((colour) => {
              const on = enabled.includes(colour);
              return (
                <button
                  key={colour}
                  type="button"
                  aria-label={colour}
                  aria-pressed={on}
                  className={`${tone === "dark" ? "is-dark" : ""} ${colour === shown ? "is-shown" : ""}`}
                  onMouseEnter={() => onPreview(colour)}
                  onFocus={() => onPreview(colour)}
                  onClick={() => onToggle(colour, !on)}
                >
                  <i style={{ background: swatches[colour] ?? "var(--color-neutral-300)" }}>
                    {on && <CheckIcon weight="bold" />}
                    {own(colour) && <u aria-hidden="true" />}
                  </i>
                  <span>{colour.replace(/-/g, " ")}</span>
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
