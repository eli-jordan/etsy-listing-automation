import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from "react";
import { useIsPhone } from "../../../phone/usePhone";
import { type Point, compose, homography, toPhoto } from "./pose";
import type { BackingPx, PhotoPoint, PhotoQuad } from "../../../pixels";
import { type LiveSource, useLiveScene } from "./useLiveScene";
import type { Gesture, Layer, Positioning } from "./usePositioning";

interface Props {
  positioning: Positioning;
  composite: string;
  title: string;
  source: LiveSource;
}

const HANDLE_HALF_SCREEN_PX = 5;
const STEM_SCREEN_PX = 22;

/** The scene drawn live while the position is ahead of the composite: it appears at once and
 * fades, so the render's small differences don't snap. */
const LIVE =
  "tp-live pointer-events-none opacity-0 [transition:opacity_160ms_ease-out] [&_canvas]:block [&_canvas]:h-full [&_canvas]:w-full";
const LIVE_ON =
  "tp-live tp-live--on pointer-events-none opacity-100 [transition:none] [&_canvas]:block [&_canvas]:h-full [&_canvas]:w-full";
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

/** CSS `matrix3d` taking a `w` x `h` element onto `quad`. */
function warp(quad: PhotoQuad, w: number, h: number): string {
  const [a, b, c, d, e, f, g, i, j] = homography(quad);
  const m = [a / w, d / w, 0, g / w, b / h, e / h, 0, i / h, 0, 0, 1, 0, c, f, 0, j];
  return `matrix3d(${m.join(",")})`;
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

export function PositionStage({ positioning, composite, title, source }: Props) {
  const { size, layers, selected, aheadOfComposite: live } = positioning;
  const svg = useRef<SVGSVGElement>(null);
  const phone = useIsPhone();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [photoPxPerScreenPx, setPhotoPxPerScreenPx] = useState(size.w / 480);

  useLayoutEffect(() => {
    const measure = () => {
      const rect = svg.current?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        setPhotoPxPerScreenPx(1 / Math.min(rect.width / size.w, rect.height / size.h));
      }
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [size.w, size.h]);

  /** Through `preserveAspectRatio`'s default meet. */
  function photoPoint(event: PointerEvent): PhotoPoint {
    const rect = svg.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const scale = Math.min(rect.width / size.w, rect.height / size.h);
    const left = rect.left + (rect.width - size.w * scale) / 2;
    const top = rect.top + (rect.height - size.h * scale) / 2;
    return { x: (event.clientX - left) / scale, y: (event.clientY - top) / scale };
  }

  function start(event: PointerEvent, gesture: Gesture, id: string) {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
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

  return (
    <svg
      ref={svg}
      {...(phone ? { "data-swipe-ignore": "" } : {})}
      className="tp-stage block h-full w-auto max-w-full touch-none rounded-md phone:[.adjust-screen_.preview-stage--large>&]:absolute phone:[.adjust-screen_.preview-stage--large>&]:top-2 phone:[.adjust-screen_.preview-stage--large>&]:left-2 phone:[.adjust-screen_.preview-stage--large>&]:w-[calc(100%-2*var(--space-2))] phone:[.adjust-screen_.preview-stage--large>&]:h-[calc(100%-2*var(--space-2))] phone:[.adjust-screen_.preview-stage--large>&]:max-w-none"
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
        onLoad={() => positioning.loaded(composite)}
        onError={positioning.recheck}
      />
      {live && !drawn && <Flat layers={layers} source={source} size={size} />}
      <foreignObject
        x={0}
        y={0}
        width={size.w}
        height={size.h}
        className={live && drawn ? LIVE_ON : LIVE}
      >
        <canvas ref={canvas} />
      </foreignObject>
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
  );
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
    <>
      <image href={source.photo} width={size.w} height={size.h} />
      {layers.map((layer) => (
        <FlatPrint
          key={layer.id}
          layer={layer}
          artwork={source.artwork(layer.placement)}
          size={size}
        />
      ))}
    </>
  );
}

function FlatPrint({
  layer,
  artwork,
  size,
}: {
  layer: Layer;
  artwork: string;
  size: { w: number; h: number };
}) {
  const corners = safeCompose(layer);
  const w =
    Math.hypot(
      layer.templateBox[1].x - layer.templateBox[0].x,
      layer.templateBox[1].y - layer.templateBox[0].y,
    ) || 1;
  const h =
    Math.hypot(
      layer.templateBox[3].x - layer.templateBox[0].x,
      layer.templateBox[3].y - layer.templateBox[0].y,
    ) || 1;
  return (
    <foreignObject
      x={0}
      y={0}
      width={size.w}
      height={size.h}
      className="tp-overlay pointer-events-none [&_img]:block [&_img]:h-full [&_img]:w-full"
    >
      <div
        style={{
          width: w,
          height: h,
          transformOrigin: "0 0",
          transform: warp(corners, w, h),
        }}
      >
        <img src={artwork} alt="" />
      </div>
    </foreignObject>
  );
}

function Selected({
  layer,
  photoPxPerScreenPx,
  onStart,
  onKey,
}: {
  layer: Layer;
  photoPxPerScreenPx: number;
  onStart: (event: PointerEvent, gesture: Gesture, id: string) => void;
  onKey: (event: KeyboardEvent) => void;
}) {
  const corners = safeCompose(layer);
  const outline = layer.refusal !== null && layer.stored !== null ? layer.stored : corners;
  const stem = stemOf(layer, corners, photoPxPerScreenPx);
  const half = HANDLE_HALF_SCREEN_PX * photoPxPerScreenPx;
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
