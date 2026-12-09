import { useRef, useState, type PointerEvent } from "react";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { METRICS, sharesOf, weightsOf } from "./marketShares";
import { Panel } from "./Panel";
import "./marketWeights.css";

const SEG = [
  "var(--color-accent-600)",
  "var(--color-accent-400)",
  "var(--color-accent-2-600)",
  "var(--color-accent-2-400)",
  "var(--color-neutral-600)",
  "var(--color-neutral-400)",
];
const edgesOf = (shares: number[]) =>
  shares.slice(0, -1).map((_, i) => shares.slice(0, i + 1).reduce((a, b) => a + b, 0));

export function MarketWeights({
  weights,
  defaults,
  locked,
  onSave,
}: {
  weights: Record<string, number>;
  defaults: Record<string, number>;
  locked: boolean;
  onSave: (weights: Record<string, number>) => void;
}) {
  const [shares, setShares] = useState(() => sharesOf(weights));
  const current = useRef(shares);
  const completed = useRef(shares);
  const [active, setActive] = useState<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    stack: number[];
    x: number;
    index: number | null;
    before: number[];
  } | null>(null);
  const edges = edgesOf(shares);
  const fallback = sharesOf(defaults);
  const update = (next: number[]) => {
    current.current = next;
    setShares(next);
  };
  const commit = () => {
    if (locked || current.current.every((value, i) => value === completed.current[i])) return;
    completed.current = current.current;
    onSave(weightsOf(current.current));
  };
  const move = (index: number, percent: number) => {
    const limits = edgesOf(current.current);
    const lo = index === 0 ? 0 : (limits[index - 1] ?? 0);
    const hi = limits[index + 1] ?? 100;
    const at = Math.round(Math.min(hi, Math.max(lo, percent)));
    const next = [...current.current];
    next[index] = at - lo;
    next[index + 1] = hi - at;
    update(next);
  };
  const onDown = (event: PointerEvent<HTMLSpanElement>, index: number) => {
    if (locked || event.button !== 0 || drag.current) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    const stack = edges.map((edge, i) => (edge === edges[index] ? i : -1)).filter((i) => i >= 0);
    drag.current = {
      stack,
      x: event.clientX,
      index: stack.length === 1 ? index : null,
      before: current.current,
    };
    setActive(drag.current.index);
  };
  const onMove = (event: PointerEvent<HTMLSpanElement>) => {
    const pending = drag.current;
    const rect = bar.current?.getBoundingClientRect();
    if (locked || !pending || !rect?.width) return;
    if (pending.index === null) {
      const dx = event.clientX - pending.x;
      if (Math.abs(dx) < 2) return;
      pending.index = dx < 0 ? Math.min(...pending.stack) : Math.max(...pending.stack);
      setActive(pending.index);
    }
    move(pending.index, ((event.clientX - rect.left) / rect.width) * 100);
  };
  const finish = () => {
    if (!drag.current) return;
    drag.current = null;
    setActive(null);
    commit();
  };
  const cancel = () => {
    if (drag.current) update(drag.current.before);
    drag.current = null;
    setActive(null);
  };

  return (
    <Panel
      id="settings-market"
      title="Market SEO scoring"
      lede="How much each signal counts when ranking comparable Etsy listings. Drag the dividers to share out 100%; the arrow keys move a focused divider by 1 (Shift for 5)."
    >
      <div
        className={`sp-weights relative mt-2 mb-4 flex h-[40px] touch-none rounded-sm bg-bg select-none ${locked ? "pointer-events-none" : ""}`}
        ref={bar}
      >
        {shares.map((share, i) => (
          <span
            key={METRICS[i]?.key}
            className="flex items-center justify-center overflow-hidden text-[12.5px] font-bold whitespace-nowrap text-bg first:rounded-l-sm nth-6:rounded-r-sm"
            style={{ width: `${share}%`, background: SEG[i] }}
            title={`${METRICS[i]?.label}: ${share}%`}
          >
            {share >= 9 ? `${share}%` : ""}
          </span>
        ))}
        {edges.map((edge, i) => (
          <span
            key={i}
            role="separator"
            tabIndex={locked ? -1 : 0}
            aria-disabled={locked}
            aria-orientation="vertical"
            aria-label={`Between ${METRICS[i]?.label} and ${METRICS[i + 1]?.label}`}
            aria-valuenow={edge}
            aria-valuemin={edges[i - 1] ?? 0}
            aria-valuemax={edges[i + 1] ?? 100}
            aria-valuetext={`${METRICS[i]?.label} ${shares[i]}%, ${METRICS[i + 1]?.label} ${shares[i + 1]}%`}
            className={`sp-weights__divider absolute top-[-6px] bottom-[-6px] grid w-[18px] cursor-col-resize place-items-center outline-none [transform:translateX(-50%)] focus-visible:z-30! phone:before:absolute phone:before:inset-x-[-13px] phone:before:inset-y-0 ${active === i ? "is-active" : ""}`}
            style={{ left: `${edge}%`, zIndex: active === i ? 20 : 10 + i }}
            onPointerDown={(event) => onDown(event, i)}
            onPointerMove={onMove}
            onPointerUp={finish}
            onPointerCancel={cancel}
            onLostPointerCapture={finish}
            onKeyDown={(event) => {
              if (locked || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
              event.preventDefault();
              move(
                i,
                (edgesOf(current.current)[i] ?? 0) +
                  (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 5 : 1),
              );
              commit();
            }}
          >
            <span className="sp-weights__grip h-full w-[6px] rounded-[3px] bg-bg [box-shadow:0_0_0_1px_color-mix(in_srgb,var(--color-text)_30%,transparent),0_1px_3px_rgb(40_30_20/0.25)] [transition:transform_0.1s] motion-reduce:[transition:none]" />
          </span>
        ))}
      </div>
      <ul className="m-0 grid list-none grid-cols-3 gap-x-6 gap-y-0 p-0 [@media(max-width:950px)_and_(not_(max-width:580px))]:grid-cols-2 [@media(max-width:580px)]:grid-cols-[1fr]">
        {METRICS.map((metric, i) => (
          <li
            key={metric.key}
            className={`grid grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-[6px] border-b border-b-divider py-2 ${shares[i] === 0 ? "opacity-60" : ""}`}
          >
            <span
              className="h-[10px] w-[10px] rounded-[2px] [outline:1px_solid_var(--color-divider)]"
              style={{ background: shares[i] ? SEG[i] : "transparent" }}
            />
            <span className="flex flex-col">
              <span className="text-[13px] font-semibold">{metric.label}</span>
              <span className="text-[11.5px] text-ink-55">{metric.hint}</span>
            </span>
            <span
              className={`sp-legend__pct ${shares[i] === 0 ? "text-[12.5px] font-medium" : "text-[14px] font-bold"}`}
            >
              {shares[i] === 0 ? "Not counted" : `${shares[i]}%`}
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-center justify-between text-[12.5px] [@media(max-width:950px)]:flex-wrap [@media(max-width:950px)]:gap-3">
        <span className="text-ink-62">
          A signal at 0% is not counted. Drag its divider out to bring it back.
        </span>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={locked || shares.every((value, i) => value === fallback[i])}
          onClick={() => {
            update(fallback);
            commit();
          }}
        >
          <ArrowCounterClockwiseIcon size={15} /> Reset to defaults
        </button>
      </div>
    </Panel>
  );
}
