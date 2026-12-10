import { counter, type Kind } from "./rowKinds";
import { Count, type DotTone } from "./ui";

const SEGMENTS: [Kind, string][] = [
  ["drafted", "var(--color-accent-2)"],
  ["drafting", "var(--color-accent)"],
  ["queued", "var(--color-neutral-500)"],
  ["retry", "var(--color-danger)"],
];

const DOTS: [Kind, DotTone, string][] = [
  ["drafted", "ok", "drafted"],
  ["drafting", "busy", "drafting"],
  ["queued", "idle", "queued"],
  ["retry", "error", "need retry"],
];

const QUIET: [Kind, string][] = [
  ["stopped", "stopped"],
  ["deployed", "cancelled for deploy"],
  ["deleted", "deleted"],
];

/** The batch's rows by state as one coloured bar. */
export function ProgressBar({ kinds }: { kinds: Kind[] }) {
  const count = counter(kinds);
  const total = kinds.length || 1;
  return (
    <div
      className="flex h-[6px] overflow-hidden rounded-[99px] bg-neutral-300 [&>span]:block [&>span]:h-full"
      aria-hidden="true"
    >
      {SEGMENTS.map(([kind, color]) => (
        <span key={kind} style={{ width: `${(count(kind) / total) * 100}%`, background: color }} />
      ))}
    </div>
  );
}

/** How many rows are in each state; stopped, cancelled and deleted only when some are. */
export function KindCounts({ kinds }: { kinds: Kind[] }) {
  const count = counter(kinds);
  return (
    <>
      {DOTS.map(([kind, dot, label]) => (
        <Count key={kind} dot={dot}>
          <strong>{count(kind)}</strong> {label}
        </Count>
      ))}
      {QUIET.filter(([kind]) => count(kind) > 0).map(([kind, label]) => (
        <Count key={kind} className="text-ink-soft">
          <strong>{count(kind)}</strong> {label}
        </Count>
      ))}
    </>
  );
}
