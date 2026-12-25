// What every direction shares: a gallery picture, the large view, words edited in place, the
// setup check and the tags. State is local to the frame; nothing is saved.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  BATCH_SETUP,
  DESCRIPTIONS,
  GARMENTS,
  LISTINGS,
  PRICES,
  REVIEWED,
  type Listing,
  type Media,
  type Setup,
} from "./_fixtures";
import "../../../src/tailwind.css";
import "./_review.css";

/** The batch as the seller works through it. */
export function useReview(start: string[] = REVIEWED) {
  const [listings, setListings] = useState(LISTINGS);
  const [done, setDone] = useState(() => new Set(start));
  const patch = (id: string, change: Partial<Listing>) =>
    setListings((all) => all.map((l) => (l.id === id ? { ...l, ...change } : l)));
  const review = (id: string, next: boolean) =>
    setDone((was) => {
      const now = new Set(was);
      if (next) now.add(id);
      else now.delete(id);
      return now;
    });
  return { listings, done, patch, review };
}

export function Picture({ media, label = true }: { media: Media; label?: boolean }) {
  return (
    <>
      <img src={media.src} alt={media.name} draggable={false} />
      {label && media.kind === "colour" && <span className="br-pic__colour">{media.colour}</span>}
      {media.kind === "video" && (
        <span className="br-pic__play" aria-hidden="true">
          <PlayIcon weight="fill" />
        </span>
      )}
    </>
  );
}

/** The column count that shows every picture at once, as large as the space allows. The first
 * picture takes two columns and two rows. */
export function useFit(count: number, gap: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ cols: 6, size: 120 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const { clientWidth: w, clientHeight: h } = el;
      let best = { cols: 3, size: 0 };
      for (let cols = 3; cols <= 12; cols++) {
        const rows = Math.ceil((count + 3) / cols);
        const size = Math.floor(Math.min((w - gap * (cols - 1)) / cols, (h - gap * (rows - 1)) / rows));
        if (size > best.size) best = { cols, size };
      }
      setFit((was) => (was.cols === best.cols && was.size === best.size ? was : best));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [count, gap]);
  return { ref, ...fit };
}

export const colourLine = (m: Media) => (m.colour ? `${m.name}, ${m.colour}` : m.name);

/** One picture as large as its space, stepped through with the arrows. */
export function LargeView({
  media,
  at,
  onStep,
  onClose,
  actions,
}: {
  media: Media[];
  at: number;
  onStep: (at: number) => void;
  onClose: () => void;
  actions?: React.ReactNode;
}) {
  const m = media[at];
  const go = (by: number) => onStep((at + by + media.length) % media.length);
  return (
    <div className="br-large" role="dialog" aria-label={colourLine(m)}>
      <div className="br-large__bar">
        <span>
          <b>{colourLine(m)}</b> <span className="br-soft">{`${at + 1} of ${media.length}`}</span>
        </span>
        <span className="br-large__actions">
          {actions}
          <button type="button" className="btn-icon" aria-label="Close" onClick={onClose}>
            <XIcon />
          </button>
        </span>
      </div>
      <div className="br-large__stage">
        <button type="button" className="br-round" aria-label="Previous image" onClick={() => go(-1)}>
          <ArrowLeftIcon weight="bold" />
        </button>
        <span className="br-pic br-large__pic">
          <Picture media={m} />
        </span>
        <button type="button" className="br-round" aria-label="Next image" onClick={() => go(1)}>
          <ArrowRightIcon weight="bold" />
        </button>
      </div>
    </div>
  );
}

/** Reads as text, edits in place: a click puts the cursor in it. */
export function Words({
  label,
  value,
  onChange,
  max,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  max?: number;
  className?: string;
}) {
  const over = max !== undefined && value.length > max;
  return (
    <label className={`br-words ${className}`}>
      <span className="br-words__label">
        {label}
        {max !== undefined && (
          <span className={over ? "br-words__count is-over" : "br-words__count"}>
            {value.length}/{max}
          </span>
        )}
      </span>
      <textarea
        rows={1}
        value={value}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
        onKeyDown={(e) => {
          if (e.key === "Escape" || e.key === "Enter") e.currentTarget.blur();
          e.stopPropagation();
        }}
      />
    </label>
  );
}

const ROWS: { key: keyof Setup; label: string; about: Record<string, string> }[] = [
  { key: "garment", label: "Garment", about: GARMENTS },
  { key: "pricing", label: "Pricing", about: PRICES },
  { key: "description", label: "Description", about: DESCRIPTIONS },
];

/** Garment, pricing and description: quiet while they match the batch, loud when one doesn't. */
export function SetupCheck({ setup, onFix }: { setup: Setup; onFix: (key: keyof Setup) => void }) {
  return (
    <dl className="br-setup">
      {ROWS.map(({ key, label, about }) => {
        const odd = setup[key] !== BATCH_SETUP[key];
        return (
          <div key={key} className={odd ? "br-setup__row is-odd" : "br-setup__row"}>
            <dt>{label}</dt>
            <dd>
              <b>{setup[key]}</b>
              <span>{about[setup[key]]}</span>
              {odd && (
                <span className="br-setup__odd">
                  The rest of the batch uses {BATCH_SETUP[key]}.{" "}
                  <button type="button" className="btn-link" onClick={() => onFix(key)}>
                    Use {BATCH_SETUP[key]}
                  </button>
                </span>
              )}
            </dd>
            {odd ? (
              <WarningIcon weight="fill" className="br-setup__mark" aria-label="Different" />
            ) : (
              <CheckIcon weight="bold" className="br-setup__mark" aria-label="Same as the batch" />
            )}
          </div>
        );
      })}
    </dl>
  );
}

export function Tags({ tags }: { tags: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="br-tags">
      <button type="button" className="btn-quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
        {tags.length} tags <CaretDownIcon className="br-tags__caret" weight="bold" />
      </button>
      {open && (
        <div className="br-tags__list">
          {tags.map((t) => (
            <span key={t} className="tag tag-neutral">
              {t}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Keys that work wherever the cursor isn't in a field. */
export function useKeys(keys: Record<string, () => void>) {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || el.closest?.("textarea, input, select")) return;
      if (e.key === "Enter" && el.closest?.("button, a")) return;
      const run = latest.current[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);
}
