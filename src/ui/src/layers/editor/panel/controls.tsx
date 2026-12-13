import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { type ReactNode, useId, useState } from "react";

const CLOSED = "image-editor-sections";

function remembered(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(CLOSED) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

/** A panel section whose heading opens and closes it; the browser remembers which are open
 * (interactions.md, *The side panel*). `closed` is how it starts before the seller chooses. */
export function Section({
  title,
  aside,
  closed = false,
  children,
}: {
  title: string;
  aside?: ReactNode;
  closed?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => remembered()[title] ?? !closed);
  const body = useId();
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem(CLOSED, JSON.stringify({ ...remembered(), [title]: !open }));
    } catch {
      // A browser without storage forgets it.
    }
  };
  return (
    <section className="border-b border-divider px-5 py-3 last:border-b-0">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-ink-soft uppercase"
          aria-expanded={open}
          aria-controls={body}
          onClick={toggle}
        >
          {open ? <CaretDownIcon aria-hidden="true" /> : <CaretRightIcon aria-hidden="true" />}
          {title}
        </button>
        {aside}
      </div>
      {open && (
        <div id={body} className="flex flex-col gap-3 pt-2 pb-1">
          {children}
        </div>
      )}
    </section>
  );
}

/** The panel's head: a title (and a chip), and a close button that deselects. */
export function PanelHead({
  title,
  chip,
  onClose,
}: {
  title: string;
  chip?: ReactNode;
  onClose?: () => void;
}) {
  return (
    <header className="flex min-h-14 items-center gap-2 border-b border-divider px-5">
      <h2 className="truncate text-base font-semibold">{title}</h2>
      {chip}
      {onClose && (
        <button type="button" className="btn-icon ml-auto" aria-label="Close" onClick={onClose}>
          <XIcon aria-hidden="true" />
        </button>
      )}
    </header>
  );
}

/** A labelled setting: label at the left, its control at the right, or under it when `stack`. */
export function Row({
  label,
  stack = false,
  children,
}: {
  label: ReactNode;
  stack?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={stack ? "flex flex-col gap-1.5" : "grid grid-cols-[96px_1fr] items-center gap-2"}
    >
      <span className="text-sm text-ink-soft">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const round = (value: number) => String(Math.round(value * 100) / 100);

/** A number typed in place, committed as it's typed (a click on the canvas never blurs it). */
export function NumberField({
  label,
  value,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-1">
      <input
        type="text"
        inputMode="decimal"
        className="input w-[84px] text-right tabular-nums"
        aria-label={label}
        value={draft ?? round(value)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setDraft(e.target.value);
          const next = Number(e.target.value);
          if (e.target.value.trim() !== "" && !Number.isNaN(next)) onChange(next);
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
        }}
      />
      {unit && <span className="text-sm text-ink-soft">{unit}</span>}
    </span>
  );
}

export function Slider({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  return (
    <span className="flex items-center gap-2">
      <input
        type="range"
        className="min-w-0 flex-1"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <NumberField label={`${label} value`} value={value} unit={unit} onChange={onChange} />
    </span>
  );
}

const SWATCHES = [
  "#1f1d1a",
  "#ffffff",
  "#fbfaf6",
  "#d93a3a",
  "#f2b84b",
  "#2f8577",
  "#2f6fed",
  "#7a4fd6",
  "#e86fa6",
  "#8a5a3c",
];

/** The prototype's swatches and a custom colour (P5). */
export function ColourField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const current = value.toLowerCase();
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={label}>
      {SWATCHES.map((colour) => (
        <button
          key={colour}
          type="button"
          role="radio"
          aria-checked={current === colour}
          aria-label={colour}
          className={[
            "size-6 rounded-full border border-divider",
            current === colour ? "outline-2 outline-offset-2 outline-accent" : "",
          ].join(" ")}
          style={{ background: colour }}
          onClick={() => onChange(colour)}
        />
      ))}
      <label
        className="relative size-6 cursor-pointer overflow-hidden rounded-full border border-divider [background:conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]"
        title="Custom colour"
      >
        <input
          type="color"
          className="absolute inset-0 cursor-pointer opacity-0"
          aria-label={`${label}: custom colour`}
          value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
    </div>
  );
}

/** Plain text, references typed in braces as text (the `{}` picker arrives in PR 6). */
export function TextArea({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <textarea
      className="input min-h-[60px] w-full resize-y py-2"
      aria-label={label}
      rows={2}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
