import { PANEL_HEADING, PILL, REALISM, ROW, SCALE, VALUE, pill } from "./calibratorUi";
import type { DisplaceConfig, ShadeBlend, ShadeConfig } from "../types";

/**
 * The two tunable passes, named for what they do to a photograph. The raw pass
 * names stay under *Advanced*: template.yaml, the goldens and every error use them.
 */

const DISPLACE_DEFAULT: DisplaceConfig = { enabled: false, strength: 0 };
const SHADE_DEFAULT: ShadeConfig = { enabled: true, opacity: 0.6, blend: "soft-light" };

/** `Natural` is `soft-light`, the config default: multiply crushes prints on dark garments. */
const SHADE_PRESETS: { label: string; blend: ShadeBlend }[] = [
  { label: "Natural", blend: "soft-light" },
  { label: "Rich", blend: "multiply" },
  { label: "Airy", blend: "grey-pivot" },
];

function percent(fraction: number): number {
  return Math.round(fraction * 100);
}

interface PassProps {
  id: string;
  title: string;
  sliderLabel: string;
  low: string;
  high: string;
  enabled: boolean;
  value: number;
  onToggle: (enabled: boolean) => void;
  onValue: (fraction: number) => void;
  children?: React.ReactNode;
}

function Pass({
  id,
  title,
  sliderLabel,
  low,
  high,
  enabled,
  value,
  onToggle,
  onValue,
  children,
}: PassProps) {
  return (
    <div className="flex flex-col gap-1">
      <div className={ROW}>
        <label className="mr-auto cursor-pointer text-md font-semibold" htmlFor={id}>
          {title}
        </label>
        <input
          id={id}
          type="checkbox"
          checked={enabled}
          onChange={(e) => onToggle(e.target.checked)}
        />
      </div>
      <div className={ROW}>
        <input
          aria-label={sliderLabel}
          type="range"
          min={0}
          max={100}
          step={1}
          value={percent(value)}
          disabled={!enabled}
          onChange={(e) => onValue(Number(e.target.value) / 100)}
        />
        <span className={VALUE}>{`${percent(value)}%`}</span>
      </div>
      <p className={SCALE}>
        {low} <span aria-hidden="true">———</span> {high}
      </p>
      {children}
    </div>
  );
}

interface Props {
  displace: DisplaceConfig;
  shade: ShadeConfig;
  onDisplaceChange: (next: DisplaceConfig) => void;
  onShadeChange: (next: ShadeConfig) => void;
}

export function PrintRealismPanel({ displace, shade, onDisplaceChange, onShadeChange }: Props) {
  return (
    <section className={REALISM} aria-label="Print realism">
      <div className="flex items-baseline justify-between">
        <h3 className={PANEL_HEADING}>Print realism</h3>
        <button
          type="button"
          className="btn btn-ghost min-h-0 p-0 phone:px-3 phone:py-0 phone:[.app\_\_controls_&]:min-h-[44px]"
          aria-label="Reset print realism"
          onClick={() => {
            onDisplaceChange(DISPLACE_DEFAULT);
            onShadeChange(SHADE_DEFAULT);
          }}
        >
          Reset
        </button>
      </div>

      <Pass
        id="realism-wrinkles"
        title="Follow fabric wrinkles"
        sliderLabel="Wrinkle strength"
        low="flat"
        high="heavy creasing"
        enabled={displace.enabled}
        value={displace.strength}
        onToggle={(enabled) => onDisplaceChange({ ...displace, enabled })}
        onValue={(strength) => onDisplaceChange({ ...displace, strength })}
      />

      <hr className="[border:0] h-[1px] bg-divider my-1 mx-0 w-full" />

      <Pass
        id="realism-shading"
        title="Pick up garment shading"
        sliderLabel="Shading strength"
        low="none"
        high="deep shadows"
        enabled={shade.enabled}
        value={shade.opacity}
        onToggle={(enabled) => onShadeChange({ ...shade, enabled })}
        onValue={(opacity) => onShadeChange({ ...shade, opacity })}
      >
        <div className="mt-1 flex flex-wrap gap-1">
          {SHADE_PRESETS.map(({ label, blend }) => (
            <button
              key={blend}
              type="button"
              className={`${PILL} ${pill(shade.blend === blend)} phone:min-h-[40px] phone:px-[16px] phone:py-0`}
              aria-pressed={shade.blend === blend}
              onClick={() => onShadeChange({ ...shade, blend })}
            >
              {label}
            </button>
          ))}
        </div>
        <p className={SCALE}>shading style</p>
      </Pass>

      <details className="text-xs [border-top:1px_dashed_var(--color-divider)] pt-2 [&_summary]:cursor-pointer [&_summary]:text-ink-soft">
        <summary>Advanced (displace / blend values)</summary>
        <dl className="grid grid-cols-[1fr_auto] gap-y-[2px] gap-x-2 m-0 mt-2 [font-family:ui-monospace,_'Cascadia_Mono',_Menlo,_monospace] text-2xs [&_dt]:text-ink-soft [&_dd]:m-0 [&_dd]:text-right">
          <dt>displace.strength</dt>
          <dd>{displace.strength.toFixed(2)}</dd>
          <dt>shade.opacity</dt>
          <dd>{shade.opacity.toFixed(2)}</dd>
          <dt>shade.blend</dt>
          <dd>{shade.blend}</dd>
        </dl>
      </details>
    </section>
  );
}
