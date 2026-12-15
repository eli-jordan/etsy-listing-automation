import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { type ReactNode, useId, useState } from "react";

const CLOSED = "image-editor-sections";

function remembered(): Record<string, boolean> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CLOSED) ?? "{}");
    if (parsed === null || typeof parsed !== "object") return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([, value]) => typeof value === "boolean"),
    );
  } catch {
    return {};
  }
}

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
    <section className="editor-section">
      <div className="editor-section-head">
        <button
          type="button"
          className="editor-section-toggle"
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
        <div id={body} className="editor-section-body">
          {children}
        </div>
      )}
    </section>
  );
}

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
    <header className="editor-panel-head">
      <h2 className="truncate">{title}</h2>
      {chip}
      {onClose && (
        <button
          type="button"
          className="btn-icon editor-panel-close"
          aria-label="Deselect layer"
          onClick={onClose}
        >
          <XIcon aria-hidden="true" />
        </button>
      )}
    </header>
  );
}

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
    <div className={`editor-row${stack ? " editor-row-stack" : ""}`}>
      <span className="editor-row-label">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const round = (value: number) => String(Math.round(value * 100) / 100);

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
    <span className="editor-number">
      <input
        type="text"
        inputMode="decimal"
        className="editor-number-input"
        aria-label={label}
        value={draft ?? round(value)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setDraft(e.target.value);
          const next = Number(e.target.value);
          if (e.target.value.trim() !== "" && Number.isFinite(next)) onChange(next);
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
        }}
      />
      {unit && <span>{unit}</span>}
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
      <NumberField
        label={`${label} value`}
        value={value}
        {...(unit ? { unit } : {})}
        onChange={onChange}
      />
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
    <div className="editor-colours" role="radiogroup" aria-label={label}>
      {SWATCHES.map((colour) => (
        <button
          key={colour}
          type="button"
          role="radio"
          aria-checked={current === colour}
          aria-label={colour}
          className="editor-swatch"
          style={{ background: colour }}
          onClick={() => onChange(colour)}
        />
      ))}
      <label className="editor-swatch editor-swatch-custom" title="Custom colour">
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
      className="input editor-text-value"
      aria-label={label}
      rows={value.split("\n").length}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
