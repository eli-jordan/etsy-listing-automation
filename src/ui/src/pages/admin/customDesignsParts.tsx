import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { type ReactNode, useId } from "react";

// The Custom designs section's pieces: cards, settings rows, numbers with their unit inside
// the field, the segmented control, tone icons and the Kittl reserve meter.

/** A row's hint, or any small grey line of explanation. */
export const HINT = "text-[13px] leading-[1.45] text-ink-62 phone:text-[12.5px]";
/** A line with a tone icon: "Ready", "Kie goes first today". */
export const STATUS = "inline-flex items-center gap-[6px] text-[13.5px] font-semibold";
export const STRONG = "text-[14px] font-semibold";

/** A card of the section, with its title and an aside when it has one. */
export function Card({
  title,
  aside,
  label,
  children,
}: {
  title?: string;
  aside?: string;
  /** The card's name when it shows no title. */
  label?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      className="mb-4 rounded-lg bg-surface px-6 py-4 phone:px-4"
      aria-label={label}
      aria-labelledby={title ? id : undefined}
    >
      {title && (
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-3">
          <h3 className="m-0 text-[20px]" id={id}>
            {title}
          </h3>
          {aside && <span className="text-[13px] text-ink-60">{aside}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

/** Two columns of cards; one on a phone. */
export function Columns({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] [align-items:start] gap-4 phone:grid-cols-[minmax(0,1fr)]">
      {children}
    </div>
  );
}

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
    <div
      className={`grid items-center border-t border-t-divider py-3 first:[border-top:none] phone:gap-3 ${stack ? "grid-cols-[minmax(0,1fr)] gap-2" : "grid-cols-[minmax(0,1fr)_auto] gap-4"}`}
      role="group"
      aria-labelledby={id}
    >
      <div className="grid min-w-0 gap-[2px]">
        <span className="text-[14.5px] font-semibold" id={id}>
          {name}
        </span>
        {hint && <span className={HINT}>{hint}</span>}
        {error && (
          <span className="text-[12.5px] text-danger" role="alert">
            {error}
          </span>
        )}
      </div>
      <div className={`flex items-center gap-2 ${stack ? "justify-start" : "justify-end"}`}>
        {children}
      </div>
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
    <span
      className={`inline-flex min-h-[36px] cursor-text items-center gap-[6px] rounded-sm border bg-bg px-[12px] text-[14px] hover:border-ink-32 focus-within:border-accent focus-within:[box-shadow:0_0_0_3px_color-mix(in_srgb,var(--color-accent)_22%,transparent)] phone:min-h-[44px] ${invalid ? "border-danger" : "border-divider"}`}
    >
      {prefix && <span className={AFFIX}>{prefix}</span>}
      <input
        className="min-h-0 p-0 [border:none] [background:transparent] font-[inherit] text-[length:inherit] leading-[inherit] font-semibold text-right text-text tabular-nums caret-accent outline-none"
        value={text}
        aria-label={label}
        aria-invalid={invalid || undefined}
        inputMode="decimal"
        style={{ width: `${width + 1}ch` }}
        onChange={(event) => onText(event.target.value)}
        onBlur={onBlur}
      />
      {unit && <span className={AFFIX}>{unit}</span>}
    </span>
  );
}

const AFFIX = "whitespace-nowrap text-ink-58";

/** The app's segmented control (`.seg`), as a radio group; two to a line on a phone. */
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
    <div
      className="seg phone:grid phone:w-full phone:grid-cols-2"
      role="radiogroup"
      aria-label={label}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          className={`seg-opt phone:min-h-[44px] phone:justify-center ${option.value === value ? "seg-opt--on" : "text-inherit hover:bg-ink-7"}`}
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
    return <CheckCircleIcon size={size} weight="fill" className="flex-none text-accent-2-600" />;
  if (tone === "warn")
    return <WarningIcon size={size} weight="fill" className="flex-none text-warning" />;
  return <WarningCircleIcon size={size} weight="fill" className="flex-none text-danger" />;
}

/** Kittl credits a day until renewal against the reserve, as a small meter. */
export function ReserveMeter({ perDay, reserve }: { perDay: number; reserve: number }) {
  const scale = Math.max(perDay, reserve, 1) * 1.25;
  return (
    <div className="relative h-[6px] rounded-pill bg-ink-10" aria-hidden="true">
      <div
        className={`h-full rounded-[inherit] ${perDay < reserve ? "bg-warning" : "bg-accent-2"}`}
        style={{ width: `${(perDay / scale) * 100}%` }}
      />
      <div
        className="absolute top-[-3px] h-[12px] w-[2px] rounded-[1px] bg-text"
        style={{ left: `${(reserve / scale) * 100}%` }}
      />
    </div>
  );
}
