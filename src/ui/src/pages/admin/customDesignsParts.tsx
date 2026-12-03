import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { type ReactNode, useId } from "react";

// The Custom designs section's pieces: settings rows, numbers with their unit inside the
// field, the segmented control, tone icons and the Kittl reserve meter.

/** A settings row: the name, a one-line hint and any error on the left, the control right. */
export function Row({
  name,
  hint,
  error,
  stack = false,
  children,
}: {
  name: string;
  hint?: ReactNode;
  error?: string | null;
  /** The control under the text, for a wide control in a narrow card. */
  stack?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className={stack ? "cds-row cds-row--stack" : "cds-row"} role="group" aria-labelledby={id}>
      <div className="cds-row__text">
        <span className="cds-row__name" id={id}>
          {name}
        </span>
        {hint && <span className="cds-row__hint">{hint}</span>}
        {error && (
          <span className="adm-error-text" role="alert">
            {error}
          </span>
        )}
      </div>
      <div className="cds-row__control">{children}</div>
    </div>
  );
}

/** A number with its unit inside one bordered box: "24 hours", "$ 5.50". It saves on blur,
 * through `onBlur`; the caller owns the text. */
export function UnitInput({
  label,
  text,
  onText,
  onBlur,
  unit,
  prefix,
  width = 3,
  invalid = false,
}: {
  label: string;
  text: string;
  onText: (text: string) => void;
  onBlur: () => void;
  unit?: string;
  prefix?: string;
  /** Characters the field fits. */
  width?: number;
  invalid?: boolean;
}) {
  return (
    <span className={invalid ? "cds-unit cds-unit--invalid" : "cds-unit"}>
      {prefix && <span className="cds-unit__affix">{prefix}</span>}
      <input
        className="cds-unit__input"
        value={text}
        aria-label={label}
        aria-invalid={invalid || undefined}
        inputMode="decimal"
        style={{ width: `${width + 1}ch` }}
        onChange={(event) => onText(event.target.value)}
        onBlur={onBlur}
      />
      {unit && <span className="cds-unit__affix">{unit}</span>}
    </span>
  );
}

/** The app's segmented control (`.seg`), as a radio group. */
export function Seg<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="seg cds-seg" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          className={`seg-opt${option.value === value ? " seg-opt--on" : ""}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export type Tone = "ok" | "warn" | "bad";

export function ToneIcon({ tone, size = 16 }: { tone: Tone; size?: number }) {
  if (tone === "ok")
    return <CheckCircleIcon size={size} weight="fill" className="cds-tone cds-tone--ok" />;
  if (tone === "warn")
    return <WarningIcon size={size} weight="fill" className="cds-tone cds-tone--warn" />;
  return <WarningCircleIcon size={size} weight="fill" className="cds-tone cds-tone--bad" />;
}

/** Kittl credits a day until renewal against the reserve, as a small meter. */
export function ReserveMeter({ perDay, reserve }: { perDay: number; reserve: number }) {
  const scale = Math.max(perDay, reserve, 1) * 1.25;
  return (
    <div className="cds-meter" aria-hidden="true">
      <div
        className={perDay < reserve ? "cds-meter__fill cds-meter__fill--low" : "cds-meter__fill"}
        style={{ width: `${(perDay / scale) * 100}%` }}
      />
      <div className="cds-meter__mark" style={{ left: `${(reserve / scale) * 100}%` }} />
    </div>
  );
}
