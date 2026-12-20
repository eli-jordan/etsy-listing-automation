import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useIsPhone } from "../../../phone/usePhone";
import { type Point, compose, toPhoto } from "./pose";
import type { BackingPx, PhotoPoint, PhotoQuad } from "../../../pixels";
import { type LiveSource, useLiveScene } from "./useLiveScene";
import type { Gesture, Layer, Positioning } from "./usePositioning";

interface Props {
  positioning: Positioning;
  composite: string;
  title: string;
  source: LiveSource;
  /** The stage's size in its box: by default as tall as the box and as wide as the photo. */
  className?: string;
}

/** Where the photo sits, letterboxed, in a box of `rect`'s size: `preserveAspectRatio`'s meet. */
function photoBox(rect: DOMRect, size: { w: number; h: number }) {
  const scale = Math.min(rect.width / size.w, rect.height / size.h);
  return {
    scale,
    left: rect.left + (rect.width - size.w * scale) / 2,
    top: rect.top + (rect.height - size.h * scale) / 2,
  };
}

const HANDLE_HALF_SCREEN_PX = 5;
/** A finger's reach around a handle on a phone, where a 10px square can't be hit. */
const TOUCH_HALF_SCREEN_PX = 22;
const STEM_SCREEN_PX = 22;

/** The scene drawn live while the position is ahead of the composite. It lies under the stage's
 * SVG, over the photo's place in it, never inside the SVG: Safari paints a WebGL canvas in a
 * `foreignObject` unscaled, a zoomed crop over the picture and the handles (seller review 5).
 * It shows at once, and the composite fades back in over it, so the render's small differences
 * don't snap. */
const LIVE = "tp-live pointer-events-none absolute block opacity-0";
const LIVE_UNUSED = "tp-live hidden";
const LIVE_ON = "tp-live tp-live--on pointer-events-none absolute block opacity-100";
const COMPOSITE = "opacity-100 [transition:opacity_160ms_ease-out]";
const COMPOSITE_HIDDEN = "opacity-0 [transition:none]";
/** A light band under the dashed outlines, so they read on a dark garment as well as a light. */
const HALO =
  "pointer-events-none [fill:none] [stroke:var(--color-bg)] [stroke-opacity:0.7] [stroke-width:3.5] [vector-effect:non-scaling-stroke]";
const BOX_ON =
  "cursor-move [fill:transparent] [stroke-width:1.5] [vector-effect:non-scaling-stroke] focus-visible:[outline:none] focus-visible:[stroke-width:3]";
const HANDLE =
  "[fill:var(--color-bg)] [stroke:var(--color-accent)] [stroke-width:1.5] [vector-effect:non-scaling-stroke] hover:[fill:var(--color-accent)]";

const points = (quad: readonly Point[]) => quad.map((p) => `${p.x},${p.y}`).join(" ");

function safeCompose(layer: Layer): PhotoQuad {
  try {
    return compose(layer.templateBox, layer.pose);
  } catch {
    return layer.templateBox;
  }
}

function stemOf(layer: Layer, corners: PhotoQuad, photoPxPerScreenPx: number) {
  const top = { x: (corners[0].x + corners[1].x) / 2, y: (corners[0].y + corners[1].y) / 2 };
  let centre = { x: top.x, y: top.y + 1 };
  try {
    const unit = { x: 0.5 + layer.pose.offsetX, y: 0.5 + layer.pose.offsetY };
    centre = toPhoto(layer.templateBox, unit);
  } catch {
    // Keep the straight-up fallback.
  }
  const dx = top.x - centre.x;
  const dy = top.y - centre.y;
  const length = Math.hypot(dx, dy) || 1;
  return {
    top,
    end: {
      x: top.x + (dx / length) * STEM_SCREEN_PX * photoPxPerScreenPx,
      y: top.y + (dy / length) * STEM_SCREEN_PX * photoPxPerScreenPx,
    },
  };
}

export function PositionStage({
  positioning,
  composite,
  title,
  source,
  className = "h-full w-auto max-w-full rounded-md",
}: Props) {
  const { size, layers, selected, aheadOfComposite: live } = positioning;
  const svg = useRef<SVGSVGElement>(null);
  const phone = useIsPhone();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [photoPxPerScreenPx, setPhotoPxPerScreenPx] = useState(size.w / 480);
  const [overPhoto, setOverPhoto] = useState<CSSProperties>({});

  useLayoutEffect(() => {
    const measure = () => {
      const rect = svg.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      const photo = photoBox(rect, size);
      setPhotoPxPerScreenPx(1 / photo.scale);
      // The canvas's containing block: the stage's box, which places it (`relative`).
      const parent = svg.current?.parentElement;
      if (!(parent instanceof HTMLElement)) return;
      const origin = parent.getBoundingClientRect();
      setOverPhoto({
        left: photo.left - origin.left - parent.clientLeft,
        top: photo.top - origin.top - parent.clientTop,
        width: size.w * photo.scale,
        height: size.h * photo.scale,
      });
    };
    measure();
    window.addEventListener("resize", measure);
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (svg.current !== null) resized?.observe(svg.current);
    return () => {
      window.removeEventListener("resize", measure);
      resized?.disconnect();
    };
  }, [size]);

  // A finger on the stage is the design's, never the page's scroll: Safari can start a scroll
  // that `touch-action` alone doesn't hold off, and cancels the drag.
  useLayoutEffect(() => {
    const element = svg.current;
    if (!phone || element === null) return;
    const hold = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault();
    };
    element.addEventListener("touchmove", hold, { passive: false });
    return () => element.removeEventListener("touchmove", hold);
  }, [phone]);

  function photoPoint(event: PointerEvent): PhotoPoint {
    const rect = svg.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const { scale, left, top } = photoBox(rect, size);
    return { x: (event.clientX - left) / scale, y: (event.clientY - top) / scale };
  }

  function start(event: PointerEvent, gesture: Gesture, id: string) {
    event.stopPropagation();
    // A pointer already gone (a cancelled touch) can't be captured; the drag still starts.
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Moves still reach the stage, which tracks the drag.
    }
    positioning.begin(gesture, id, photoPoint(event));
  }

  function key(event: KeyboardEvent) {
    if (positioning.nudge(event.key, event.shiftKey)) event.preventDefault();
  }

  const active = layers.find((l) => l.id === selected);
  const drawn = useLiveScene(canvas, {
    source,
    look: positioning.look,
    layers: layers.map((layer) => ({
      id: layer.id,
      placement: layer.placement,
      quad: safeCompose(layer),
      box: layer.templateBox,
    })),
    size,
    backing: backingOf(size, photoPxPerScreenPx),
    visible: live,
  });

  const shown = live && drawn;
  // Until it first draws, the canvas stays out of the page and the SVG unpositioned, so the stage
  // paints as it did with nothing moved: a WebGL layer under the SVG composites it too.
  const [painted, setPainted] = useState(false);
  if (shown && !painted) setPainted(true);
  return (
    <>
      <canvas
        ref={canvas}
        className={liveLook(shown, painted)}
        style={overPhoto}
        aria-hidden="true"
      />
      <svg
        ref={svg}
        {...(phone ? { "data-swipe-ignore": "" } : {})}
        className={`tp-stage ${painted ? "relative " : ""}block touch-none select-none [-webkit-tap-highlight-color:transparent] ${className}`}
        viewBox={`0 0 ${size.w} ${size.h}`}
        onPointerMove={(event) => positioning.move(photoPoint(event))}
        onPointerUp={positioning.end}
        onPointerCancel={positioning.end}
        role="group"
        aria-label={`${title} — position`}
      >
        <image
          href={composite}
          width={size.w}
          height={size.h}
          aria-label={title}
          className={compositeLook(shown, painted)}
          onLoad={() => positioning.loaded(composite)}
          onError={positioning.recheck}
        />
        {live && !drawn && <Flat layers={layers} source={source} size={size} />}
        {positioning.ghost && active !== undefined && (
          <>
            <polygon className={HALO} points={points(active.templateBox)} />
            <polygon
              className="tp-ghost pointer-events-none [fill:none] [stroke:var(--color-text)] [stroke-dasharray:4_4] [stroke-opacity:0.45] [stroke-width:1.25] [vector-effect:non-scaling-stroke]"
              points={points(active.templateBox)}
            />
          </>
        )}
        {layers.map((layer) =>
          layer.id === selected ? (
            <Selected
              key={layer.id}
              layer={layer}
              photoPxPerScreenPx={photoPxPerScreenPx}
              touch={phone}
              onStart={start}
              onKey={key}
            />
          ) : (
            <Other
              key={layer.id}
              layer={layer}
              photoPxPerScreenPx={photoPxPerScreenPx}
              onSelect={positioning.select}
            />
          ),
        )}
      </svg>
    </>
  );
}

function compositeLook(shown: boolean, painted: boolean): string | undefined {
  if (shown) return COMPOSITE_HIDDEN;
  return painted ? COMPOSITE : undefined;
}

function liveLook(shown: boolean, painted: boolean): string {
  if (shown) return LIVE_ON;
  return painted ? LIVE : LIVE_UNUSED;
}

/** The canvas's size for this stage: sharp on
 * this screen, and never more pixels than the photo has. */
function backingOf(
  size: { w: number; h: number },
  photoPxPerScreenPx: number,
): { width: BackingPx; height: BackingPx } {
  const ratio = Math.min(1, window.devicePixelRatio / photoPxPerScreenPx);
  return { width: Math.round(size.w * ratio), height: Math.round(size.h * ratio) };
}

function Flat({
  layers,
  source,
  size,
}: {
  layers: Layer[];
  source: LiveSource;
  size: { w: number; h: number };
}) {
  return (
    <g className="tp-overlay pointer-events-none">
      <image href={source.photo} width={size.w} height={size.h} />
      {layers.map((layer) => (
        <FlatPrint key={layer.id} layer={layer} artwork={source.artwork(layer.placement)} />
      ))}
    </g>
  );
}

/** The artwork laid on the layer's box by the affine map of three of its corners: close enough
 * to the render for the moment the live scene takes to load. */
function FlatPrint({ layer, artwork }: { layer: Layer; artwork: string }) {
  const [a, b, , d] = safeCompose(layer);
  return (
    <image
      href={artwork}
      width={1}
      height={1}
      preserveAspectRatio="none"
      transform={`matrix(${b.x - a.x},${b.y - a.y},${d.x - a.x},${d.y - a.y},${a.x},${a.y})`}
    />
  );
}

function Selected({
  layer,
  photoPxPerScreenPx,
  touch,
  onStart,
  onKey,
}: {
  layer: Layer;
  photoPxPerScreenPx: number;
  /** A phone's: each handle takes a finger anywhere near it. */
  touch: boolean;
  onStart: (event: PointerEvent, gesture: Gesture, id: string) => void;
  onKey: (event: KeyboardEvent) => void;
}) {
  const corners = safeCompose(layer);
  const outline = layer.refusal !== null && layer.stored !== null ? layer.stored : corners;
  const stem = stemOf(layer, corners, photoPxPerScreenPx);
  const half = HANDLE_HALF_SCREEN_PX * photoPxPerScreenPx;
  const reach = TOUCH_HALF_SCREEN_PX * photoPxPerScreenPx;
  const grip = (x: number, y: number, gesture: Gesture) =>
    touch && (
      <circle
        className="tp-reach [fill:transparent]"
        cx={x}
        cy={y}
        r={reach}
        aria-hidden="true"
        onPointerDown={(event) => onStart(event, gesture, layer.id)}
      />
    );
  return (
    <g>
      <polygon
        className={
          layer.refusal === null
            ? `${BOX_ON} [stroke:var(--color-accent)]`
            : `tp-box--invalid ${BOX_ON} [stroke:var(--color-danger)] [stroke-dasharray:none]`
        }
        points={points(outline)}
        role="button"
        tabIndex={0}
        aria-label={`${layer.placement ?? "Design"} position — drag to move, arrow keys to nudge`}
        onPointerDown={(event) => onStart(event, "move", layer.id)}
        onKeyDown={onKey}
      />
      <line
        className="pointer-events-none [stroke:var(--color-accent)] [stroke-width:1.5] [vector-effect:non-scaling-stroke]"
        x1={stem.top.x}
        y1={stem.top.y}
        x2={stem.end.x}
        y2={stem.end.y}
      />
      {grip(stem.end.x, stem.end.y, "rotate")}
      {touch &&
        corners.map((corner, index) => <g key={index}>{grip(corner.x, corner.y, "scale")}</g>)}
      <circle
        className={`${HANDLE} cursor-grab`}
        cx={stem.end.x}
        cy={stem.end.y}
        r={half * 1.1}
        aria-label="Drag to tilt"
        onPointerDown={(event) => onStart(event, "rotate", layer.id)}
      >
        <title>Drag to tilt</title>
      </circle>
      {corners.map((corner, index) => (
        <rect
          key={index}
          className={`${HANDLE} cursor-nwse-resize`}
          x={corner.x - half}
          y={corner.y - half}
          width={half * 2}
          height={half * 2}
          aria-label="Drag to resize"
          onPointerDown={(event) => onStart(event, "scale", layer.id)}
        >
          <title>Drag to resize</title>
        </rect>
      ))}
    </g>
  );
}

function Other({
  layer,
  photoPxPerScreenPx,
  onSelect,
}: {
  layer: Layer;
  photoPxPerScreenPx: number;
  onSelect: (id: string) => void;
}) {
  const corners = safeCompose(layer);
  const label = layer.placement ?? layer.id;
  return (
    <g>
      <polygon className={HALO} points={points(corners)} />
      <polygon
        className="cursor-pointer [fill:transparent] [stroke:var(--color-text)] [stroke-dasharray:3_3] [stroke-opacity:0.35] [stroke-width:1.5] [vector-effect:non-scaling-stroke] hover:[fill:color-mix(in_srgb,var(--color-accent)_8%,transparent)] hover:[outline:none] hover:[stroke-opacity:0.7] focus-visible:[fill:color-mix(in_srgb,var(--color-accent)_8%,transparent)] focus-visible:[outline:none] focus-visible:[stroke-opacity:0.7]"
        points={points(corners)}
        role="button"
        tabIndex={0}
        aria-label={`Select ${label}`}
        onPointerDown={(event) => {
          event.stopPropagation();
          onSelect(layer.id);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onSelect(layer.id);
          }
        }}
      />
      <text
        className="pointer-events-none font-semibold [fill:var(--color-text)] [font-family:var(--font-body)] [paint-order:stroke] [stroke:var(--color-bg)] [stroke-width:3px]"
        x={corners[0].x + 4 * photoPxPerScreenPx}
        y={corners[0].y - 6 * photoPxPerScreenPx}
        fontSize={13 * photoPxPerScreenPx}
      >
        {label}
      </text>
    </g>
  );
}
