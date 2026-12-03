import { ArchiveIcon } from "@phosphor-icons/react/dist/csr/Archive";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { type ReactNode, useId, useLayoutEffect } from "react";
import { PhoneSections } from "../../../src/pages/admin/PhoneSections";
import { useIsPhone } from "../../../src/phone/usePhone";
import {
  type Kittl,
  type Message,
  PLACEHOLDERS,
  type Policy,
  SAMPLE_ORDER,
  belowReserve,
  perDay,
} from "./_fixtures";

/* ── Formatting ─────────────────────────────────────────────────────────────── */

export const usd = (value: number) => `$${value.toFixed(2)}`;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The policy as a buyer reads it, one sentence per rule. */
export function policySentence(policy: Policy) {
  const price =
    policy.extraRevisionPrice == null ? "a small fee" : usd(policy.extraRevisionPrice);
  return `${plural(policy.freeRevisions, "free revision")}, then ${price} each. Buyers are asked to reply within ${policy.replyWithinHours} hours; a quiet order prints after ${policy.printAnywayAfterHours}.`;
}

/* ── Admin chrome ───────────────────────────────────────────────────────────── */

/** The Admin page around the Custom designs section: the real page head, the section nav
 * (markup copied from AdminPage's private Nav) on a desktop, the real chips on a phone. */
export function AdminChrome({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const isPhone = useIsPhone();
  return (
    <div className="adm-page">
      <div className="page-head">
        <h1 className="page-head__title">Admin</h1>
        <span className="page-head__meta">Changes save when you leave a field</span>
      </div>
      <div className="adm-body">
        {isPhone ? (
          <PhoneSections section="custom" backupPage="status" onPick={() => {}} />
        ) : (
          <DesktopNav />
        )}
        <div className={wide ? "cda-content cda-content--wide" : "cda-content"}>{children}</div>
      </div>
    </div>
  );
}

function DesktopNav() {
  const item = (label: string, active = false) => (
    <a
      key={label}
      href="#"
      className={active ? "s-subnav__item is-active" : "s-subnav__item"}
      aria-current={active ? "page" : undefined}
    >
      {label}
    </a>
  );
  return (
    <nav className="adm-sections adm-sections--described" aria-label="Admin sections">
      <a href="#" className="adm-sections__item">
        <span className="adm-sections__icon">
          <StorefrontIcon size={18} />
        </span>
        <span className="adm-sections__text">
          <span className="adm-sections__label">Shop</span>
          <span className="adm-sections__hint">shop.yaml</span>
        </span>
      </a>
      <div className="s-subnav">
        {item("Connected shops")}
        {item("Listing defaults")}
      </div>
      <a href="#" className="adm-sections__item adm-sections__item--active">
        <span className="adm-sections__icon">
          <SlidersHorizontalIcon size={18} />
        </span>
        <span className="adm-sections__text">
          <span className="adm-sections__label">Settings</span>
          <span className="adm-sections__hint">settings.yaml</span>
        </span>
      </a>
      <div className="s-subnav">
        {item("AI")}
        {item("Template rendering")}
        {item("Custom designs", true)}
        <a href="#" className="s-subnav__item bk-subnav-backup">
          <ArchiveIcon size={15} /> Backup <span className="bk-subnav-hint">off</span>
        </a>
      </div>
    </nav>
  );
}

/** Shows the page scrolled so the element with `id` sits near the top: a frame showing a
 * section further down. Shots capture the document's top, so the main column becomes the
 * scroller for these frames and scrolls instead of the window. */
export function useScrolledTo(id: string) {
  useLayoutEffect(() => {
    if (!id) return;
    const target = document.getElementById(id);
    const main = document.querySelector<HTMLElement>(".shell__main");
    if (!target || !main) return;
    document.documentElement.classList.add("cda-scrolled");
    main.scrollTop = target.getBoundingClientRect().top - main.getBoundingClientRect().top - 24;
  }, [id]);
}

/* ── Fields ─────────────────────────────────────────────────────────────────── */

/** A number with its unit beside it, inside one bordered box: "24 hours", "$ 5.50". */
export function UnitInput({
  value,
  unit,
  prefix,
  label,
  width = 4,
  invalid,
}: {
  value: string;
  unit?: string;
  prefix?: string;
  label: string;
  width?: number;
  invalid?: boolean;
}) {
  return (
    <span className={invalid ? "cda-unit cda-unit--invalid" : "cda-unit"}>
      {prefix && <span className="cda-unit__affix">{prefix}</span>}
      <input
        className="cda-unit__input"
        defaultValue={value}
        aria-label={label}
        inputMode="decimal"
        style={{ width: `${width + 1}ch` }}
      />
      {unit && <span className="cda-unit__affix">{unit}</span>}
    </span>
  );
}

/** A settings row: the name and a one-line hint on the left, the control on the right. */
export function Row({
  name,
  hint,
  children,
  error,
  stack = false,
}: {
  name: string;
  hint?: ReactNode;
  children: ReactNode;
  error?: string;
  /** The control under the text, for wide controls in a narrow card. */
  stack?: boolean;
}) {
  const id = useId();
  return (
    <div className={stack ? "cda-row cda-row--stack" : "cda-row"} role="group" aria-labelledby={id}>
      <div className="cda-row__text">
        <span className="cda-row__name" id={id}>
          {name}
        </span>
        {hint && <span className="cda-row__hint">{hint}</span>}
        {error && (
          <span className="adm-error-text" role="alert">
            {error}
          </span>
        )}
      </div>
      <div className="cda-row__control">{children}</div>
    </div>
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
  options: { value: T; label: string }[];
  onChange?: (value: T) => void;
}) {
  return (
    <div className="seg cda-seg" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          className={`seg-opt${option.value === value ? " seg-opt--on" : ""}`}
          onClick={() => onChange?.(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/* ── Health ─────────────────────────────────────────────────────────────────── */

export type Tone = "ok" | "warn" | "bad";

export function ToneIcon({ tone, size = 16 }: { tone: Tone; size?: number }) {
  if (tone === "ok") return <CheckCircleIcon size={size} weight="fill" className="cda-tone cda-tone--ok" />;
  if (tone === "warn") return <WarningIcon size={size} weight="fill" className="cda-tone cda-tone--warn" />;
  return <WarningCircleIcon size={size} weight="fill" className="cda-tone cda-tone--bad" />;
}

/** Kittl's credits as a sentence about which provider goes first. */
export function kittlLine(kittl: Kittl) {
  return belowReserve(kittl)
    ? `${perDay(kittl)} a day left until ${kittl.renewsOn}, under the ${kittl.reservePerDay} you keep: Kie goes first`
    : `${perDay(kittl)} a day left until ${kittl.renewsOn}, over the ${kittl.reservePerDay} you keep`;
}

/** Credits per day until renewal against the reserve, as a small meter. */
export function ReserveMeter({ kittl }: { kittl: Kittl }) {
  const scale = Math.max(perDay(kittl), kittl.reservePerDay) * 1.25;
  const low = belowReserve(kittl);
  return (
    <div className="cda-meter" aria-hidden="true">
      <div
        className={low ? "cda-meter__fill cda-meter__fill--low" : "cda-meter__fill"}
        style={{ width: `${(perDay(kittl) / scale) * 100}%` }}
      />
      <div className="cda-meter__mark" style={{ left: `${(kittl.reservePerDay / scale) * 100}%` }} />
    </div>
  );
}

/* ── Buyer messages ─────────────────────────────────────────────────────────── */

const SAMPLES = Object.fromEntries(PLACEHOLDERS.map((p) => [p.key, p.sample]));

/** The template filled from the sample order, filled values marked. */
export function FilledText({ body, clamp }: { body: string; clamp?: number }) {
  const parts = body.split(/(\{[a-z_]+\})/g);
  return (
    <p
      className={clamp ? "cda-filled cda-filled--clamp" : "cda-filled"}
      style={clamp ? { WebkitLineClamp: clamp } : undefined}
    >
      {parts.map((part, index) => {
        const key = /^\{([a-z_]+)\}$/.exec(part)?.[1];
        if (!key) return part;
        return (
          <mark key={index} className="cda-fill" title={`{${key}}`}>
            {SAMPLES[key] ?? part}
          </mark>
        );
      })}
    </p>
  );
}

/** The first line after the greeting, filled: a list row's one-line gist. */
export function gist(body: string) {
  const line = body.split("\n").filter((l) => l.trim() !== "")[1] ?? "";
  return line;
}

/** The message as the buyer reads it, in an Etsy-like bubble, with the sample it uses. */
export function MessagePreview({
  message,
  compact,
  label = "Preview",
}: {
  message: Message;
  compact?: boolean;
  label?: string | null;
}) {
  return (
    <div className={compact ? "cda-preview cda-preview--compact" : "cda-preview"}>
      <div className="cda-preview__head">
        {label && <span>{label}</span>}
        <button type="button" className="cda-preview__sample">
          {SAMPLE_ORDER} <CaretDownIcon size={12} />
        </button>
      </div>
      <div className="cda-bubble">
        <FilledText body={message.body} />
      </div>
    </div>
  );
}

/** Placeholder chips that insert at the caret, by their plain names. */
export function PlaceholderChips({ keys }: { keys?: string[] }) {
  const shown = keys ? PLACEHOLDERS.filter((p) => keys.includes(p.key)) : PLACEHOLDERS;
  return (
    <div className="cda-chips" role="group" aria-label="Insert a placeholder">
      <span className="cda-chips__label">Insert</span>
      {shown.map((p) => (
        <button key={p.key} type="button" className="cda-chip" title={`{${p.key}}`}>
          {p.label}
        </button>
      ))}
    </div>
  );
}

/** The template's text with the chips over it and Reset under it. */
export function MessageEditor({ message, rows = 13 }: { message: Message; rows?: number }) {
  const id = useId();
  return (
    <div className="cda-editor">
      <label className="cda-visually-hidden" htmlFor={id}>
        {message.title} text
      </label>
      <PlaceholderChips />
      <textarea id={id} className="input cda-editor__text" rows={rows} defaultValue={message.body} />
      <div className="cda-editor__foot">
        <span className="cda-file">{message.file}</span>
        {message.edited && (
          <button type="button" className="btn btn-ghost cda-reset">
            <ArrowCounterClockwiseIcon size={14} /> Reset to default
          </button>
        )}
        <span className="adm-save adm-save--ok" role="status">
          <CheckCircleIcon size={14} /> Saved
        </span>
      </div>
    </div>
  );
}
