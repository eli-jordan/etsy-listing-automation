// SPIKE, throwaway. Small form controls for the panel.
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons.jsx";

// Panel sections with a plain-text title open and close from their heading; closed ones are remembered.
const CLOSED = "overlay-spike:closed-sections";
const closedSections = new Set(JSON.parse(localStorage.getItem(CLOSED) ?? "[]"));

export function Section({ title, aside, children, className = "" }) {
  const collapsible = typeof title === "string";
  const [open, setOpen] = useState(() => !collapsible || !closedSections.has(title));
  const toggle = () => {
    if (open) closedSections.add(title);
    else closedSections.delete(title);
    localStorage.setItem(CLOSED, JSON.stringify([...closedSections]));
    setOpen(!open);
  };
  return (
    <section className={`section ${open ? "" : "closed"} ${className}`}>
      {(title || aside) && (
        <div className="section-head">
          {collapsible ? (
            <button type="button" className="section-toggle" aria-expanded={open} onClick={toggle}>
              <Icon name={open ? "down" : "chevronRight"} size={13} stroke={2} />
              {title}
            </button>
          ) : (
            <span>{title}</span>
          )}
          {open && aside}
        </div>
      )}
      {open && children}
    </section>
  );
}

export function Row({ label, children, extra }) {
  return (
    <div className="row">
      <span className="row-label">
        {label}
        {extra}
      </span>
      <div className="row-control">{children}</div>
    </div>
  );
}

export function IconButton({ icon, label, onClick, active, disabled, size = 18, className = "", kbd }) {
  return (
    <button type="button" className={`icon-btn ${active ? "active" : ""} ${className}`} onClick={onClick} disabled={disabled} aria-label={label} data-tip={kbd ? `${label}  ${kbd}` : label}>
      <Icon name={icon} size={size} />
    </button>
  );
}

export function Button({ children, onClick, kind = "plain", icon, disabled, title, className = "" }) {
  return (
    <button type="button" className={`btn btn-${kind} ${className}`} onClick={onClick} disabled={disabled} title={title}>
      {icon && <Icon name={icon} size={16} />}
      {children}
    </button>
  );
}

/** A slider with a typed value next to it. Commits continuously (merged into one undo step). */
export function Slider({ value, min, max, step = 1, onChange, unit = "", format }) {
  return (
    <div className="slider">
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <NumberField value={value} onChange={onChange} unit={unit} format={format} />
    </div>
  );
}

export function NumberField({ value, onChange, unit = "", format }) {
  const [draft, setDraft] = useState(null);
  const shown = draft ?? (format ? format(value) : String(Math.round(value * 100) / 100));
  return (
    <label className="number">
      <input
        value={shown}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const v = e.target.value;
          setDraft(v);
          // Commit as you type: a click on the canvas never blurs this input.
          if (v.trim() !== "" && !Number.isNaN(Number(v))) onChange(Number(v));
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.target.blur();
          if (e.key === "Escape") {
            setDraft(null);
            e.target.blur();
          }
          e.stopPropagation();
        }}
      />
      {unit && <span>{unit}</span>}
    </label>
  );
}

export function TextField({ value, onChange, placeholder, multiline, onCommit, autoFocus }) {
  const Tag = multiline ? "textarea" : "input";
  return (
    <Tag
      className={multiline ? "field field-multi" : "field"}
      value={value ?? ""}
      placeholder={placeholder}
      autoFocus={autoFocus}
      rows={multiline ? 2 : undefined}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onCommit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (!multiline && e.key === "Enter") e.target.blur();
      }}
    />
  );
}

export function Segmented({ value, options, onChange }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button key={o.value} type="button" className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)} title={o.title ?? o.label}>
          {o.icon ? <Icon name={o.icon} size={16} /> : o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ value, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={!!value} className={`toggle ${value ? "on" : ""}`} onClick={() => onChange(!value)}>
      <span className="knob" />
      {label && <span className="toggle-label">{label}</span>}
    </button>
  );
}

const SWATCHES = ["#1f1d1a", "#ffffff", "#fbfaf6", "#d93a3a", "#f2b84b", "#2f8577", "#2f6fed", "#7a4fd6", "#e86fa6", "#8a5a3c"];

export function ColourField({ value, onChange }) {
  return (
    <div className="colour">
      {SWATCHES.map((c) => (
        <button key={c} type="button" className={`swatch ${value?.toLowerCase() === c ? "on" : ""}`} style={{ background: c }} onClick={() => onChange(c)} aria-label={c} />
      ))}
      <label className="swatch custom" style={{ background: value }} title="Custom colour">
        <input type="color" value={/^#[0-9a-f]{6}$/i.test(value ?? "") ? value : "#000000"} onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  );
}

/** A tiny anchored menu. */
export function Menu({ anchor, onClose, children, align = "right", style }) {
  const ref = useRef(null);
  useEffect(() => {
    const away = (e) => {
      if (ref.current && !ref.current.contains(e.target) && !anchor?.contains(e.target)) onClose();
    };
    const esc = (e) => e.key === "Escape" && onClose();
    setTimeout(() => window.addEventListener("pointerdown", away), 0);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [anchor, onClose]);
  return (
    <div ref={ref} className={`menu menu-${align}`} style={style} onKeyDown={(e) => e.stopPropagation()}>
      {children}
    </div>
  );
}

export function MenuItem({ children, onClick, icon, hint, danger }) {
  return (
    <button type="button" className={`menu-item ${danger ? "danger" : ""}`} onClick={onClick}>
      {icon && <Icon name={icon} size={16} />}
      <span>{children}</span>
      {hint && <span className="menu-hint">{hint}</span>}
    </button>
  );
}
