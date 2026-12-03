import type { ReactNode } from "react";
import type { Colour } from "./_fixtures";

/**
 * The Variants tab's markup (src/pages/editor/VariantsTab.tsx) fed fixture props: garment
 * select, sizes, shade buttons, colour rows, then the stage and whatever sits under it.
 * `chip` gives each row the small print the app shows beside a sold colour.
 */
export function VariantsPane({
  profile,
  sizes,
  colours,
  previewed,
  stage,
  below,
  chip,
}: {
  profile: string | null;
  sizes: string[];
  colours: Colour[];
  previewed: string | null;
  stage: ReactNode;
  below?: ReactNode;
  chip?: (colour: Colour) => string | null;
}) {
  const enabled = colours.filter((c) => c.enabled).length;
  return (
    <div className="layout--variants">
      <fieldset>
        <legend>Variants</legend>

        <div className="field">
          <label htmlFor="variants-garment">Garment profile</label>
          <select id="variants-garment" defaultValue={profile ?? ""}>
            {profile === null ? (
              <option value="">Select a garment profile…</option>
            ) : (
              <option value={profile}>{profile}</option>
            )}
          </select>
        </div>

        {profile !== null && (
          <>
            <div className="field">
              <label>Sizes</label>
              <div className="garment-card__sizes">
                {sizes.map((size) => (
                  <span key={size} className="size-pill">
                    {size}
                  </span>
                ))}
              </div>
            </div>

            <div className="field">
              <div className="colors-panel__head">
                <label style={{ margin: 0 }}>Colours</label>
                <span className="colors-panel__count">
                  {enabled} of {colours.length} included
                </span>
              </div>
              <div className="shade-picker">
                <button type="button" className="btn-like btn-sm">
                  Dark
                </button>
                <button type="button" className="btn-like btn-sm">
                  Light
                </button>
                <span className="shade-picker__hint">only these shades</span>
              </div>
              {colours.map((colour) => {
                const file = colour.enabled && chip ? chip(colour) : null;
                return (
                  <div
                    key={colour.name}
                    className={[
                      "color-row",
                      colour.name === previewed ? "color-row--selected" : "",
                      colour.enabled ? "" : "color-row--off",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    <button type="button" className="color-row__text" aria-label={`Preview ${colour.name}`}>
                      <span className="color-row__swatch" style={{ background: colour.swatch }} aria-hidden="true" />
                      <span className="color-row__name">{colour.name}</span>
                    </button>
                    {file !== null && (
                      <span className="ma-chip cdt-chip" style={{ background: colour.swatch }} aria-hidden="true">
                        <img src={file} alt="" />
                      </span>
                    )}
                    <span className={colour.tone === "dark" ? "tag tag-neutral" : "tag tag-accent"}>{colour.tone}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={colour.enabled}
                      aria-label={colour.name}
                      className={colour.enabled ? "switch switch--on" : "switch"}
                    >
                      <span className="switch__knob" />
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </fieldset>

      <div className="variants-preview">
        <div className="preview-stage preview-stage--large ma-stage cdt-stage">{stage}</div>
        {below}
        {profile !== null && (
          <p className="variants-preview__hint">
            Click a colour to preview it — helps judge whether it suits the design.
          </p>
        )}
      </div>
    </div>
  );
}
