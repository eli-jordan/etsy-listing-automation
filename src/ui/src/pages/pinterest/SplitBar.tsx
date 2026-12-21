// A split bar with draggable dividers, lifted from the prototype (itself adapted from Admin's
// market weights), so Settings' "What to pin" shares out 100% the way Market SEO scoring does.
// A drag shows as it moves and saves once, on release; each arrow key press saves.
import { useRef, useState, type PointerEvent } from "react";
import "../admin/marketWeights.css";

/** A segment's words: its label and share when it is wide enough, the share alone when
 * narrower. A phone is too narrow for labels at all, so it shows the shares and the legend
 * under the bar names them. */
function SegLabel({ label, share }: { label: string | undefined; share: number }) {
  if (share < 6) return null;
  if (share < 12) return <>{`${share}%`}</>;
  return (
    <>
      {/* A flex segment trims a plain trailing space. */}
      <span className="phone:hidden">{`${label}\u00a0`}</span>
      {`${share}%`}
    </>
  );
}

const edgesOf = (shares: number[]) =>
  shares.slice(0, -1).map((_, i) => shares.slice(0, i + 1).reduce((a, b) => a + b, 0));

/** `shares` with divider `index` moved to `percent`, kept between its neighbours. */
function moved(shares: number[], index: number, percent: number): number[] {
  const edges = edgesOf(shares);
  const lo = index === 0 ? 0 : (edges[index - 1] ?? 0);
  const hi = edges[index + 1] ?? 100;
  const at = Math.round(Math.min(hi, Math.max(lo, percent)));
  const next = [...shares];
  next[index] = at - lo;
  next[index + 1] = hi - at;
  return next;
}

export function SplitBar({
  name,
  labels,
  colors,
  shares,
  locked,
  onChange,
}: {
  /** What the shares are of, naming the legend: "What to pin". */
  name: string;
  labels: string[];
  colors: string[];
  shares: number[];
  locked: boolean;
  onChange: (shares: number[]) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const [dragged, setDragged] = useState<number[] | null>(null);
  const shown = dragged ?? shares;
  const edges = edgesOf(shown);
  const onMove = (event: PointerEvent<HTMLSpanElement>, index: number) => {
    const rect = bar.current?.getBoundingClientRect();
    if (locked || active !== index || !rect?.width) return;
    setDragged(moved(shown, index, ((event.clientX - rect.left) / rect.width) * 100));
  };
  const release = () => {
    if (dragged && dragged.some((s, i) => s !== shares[i])) onChange(dragged);
    setDragged(null);
    setActive(null);
  };
  return (
    <>
      <div
        ref={bar}
        className={`sp-weights relative mt-2 mb-2 flex h-[40px] touch-none rounded-sm bg-bg select-none ${locked ? "pointer-events-none opacity-90" : ""}`}
      >
        {shown.map((share, i) => (
          <span
            key={labels[i]}
            className="flex items-center justify-center overflow-hidden text-sm font-bold whitespace-nowrap text-bg first:rounded-l-sm last:rounded-r-sm"
            style={{ width: `${share}%`, background: colors[i] }}
            title={`${labels[i]}: ${share}%`}
          >
            <SegLabel label={labels[i]} share={share} />
          </span>
        ))}
        {!locked &&
          edges.map((edge, i) => (
            <span
              key={i}
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label={`Between ${labels[i]} and ${labels[i + 1]}`}
              aria-valuenow={edge}
              aria-valuetext={`${labels[i]} ${shown[i]}%, ${labels[i + 1]} ${shown[i + 1]}%`}
              className={`sp-weights__divider absolute top-[-6px] bottom-[-6px] grid w-[18px] cursor-col-resize place-items-center outline-none [transform:translateX(-50%)] phone:before:absolute phone:before:inset-x-[-13px] phone:before:inset-y-0 ${active === i ? "is-active" : ""}`}
              style={{ left: `${edge}%`, zIndex: active === i ? 20 : 10 + i }}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                setActive(i);
              }}
              onPointerMove={(event) => onMove(event, i)}
              onPointerUp={release}
              onPointerCancel={() => {
                setDragged(null);
                setActive(null);
              }}
              onKeyDown={(event) => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                const step = (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 5 : 1);
                const next = moved(shares, i, (edges[i] ?? 0) + step);
                if (next.some((s, j) => s !== shares[j])) onChange(next);
              }}
            >
              <span className="sp-weights__grip h-full w-[6px] rounded-[3px] bg-bg [box-shadow:0_0_0_1px_color-mix(in_srgb,var(--color-text)_30%,transparent),0_1px_3px_rgb(40_30_20/0.25)]" />
            </span>
          ))}
      </div>
      <ul
        className="m-0 hidden list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm font-semibold phone:flex"
        aria-label={`${name} shares`}
      >
        {shown.map((share, i) => (
          <li key={labels[i]} className="flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ background: colors[i] }}
              aria-hidden="true"
            />
            {`${labels[i]} ${share}%`}
          </li>
        ))}
      </ul>
    </>
  );
}
