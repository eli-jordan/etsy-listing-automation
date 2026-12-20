import type { ReactNode } from "react";

/** One choice of a segmented control: `label` may hold an icon; a disabled option says why in
 * `title`. */
export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
}

/** The one segmented control (`.seg`): a row of options, the chosen one filled (none while `value` is null). A radio group by default;
 * `tabs` makes it a tab list for views that swap a panel. `soft` draws it quieter, the chosen
 * option a raised pill on a tinted track. `className` is for layout. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  tabs = false,
  soft = false,
  className = "",
}: {
  label: string;
  value: T | null;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  tabs?: boolean;
  soft?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`seg ${soft ? "seg--soft " : ""}${className}`.trimEnd()}
      role={tabs ? "tablist" : "radiogroup"}
      aria-label={label}
    >
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role={tabs ? "tab" : "radio"}
            aria-checked={tabs ? undefined : on}
            aria-selected={tabs ? on : undefined}
            disabled={option.disabled}
            title={option.title}
            className={on ? "seg-opt seg-opt--on" : "seg-opt"}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
