import Konva from "konva";
import { MinusIcon } from "@phosphor-icons/react/dist/csr/Minus";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Group, Layer as KonvaLayer, Line, Rect, Stage, Transformer } from "react-konva";
import { IconButton } from "../../components/ui/IconButton";
import type { LoadImage } from "../core/build";
import { describeScene, type Spec } from "../core/describe";
import { newShape, newText, numberOf, partScale, scaled, within } from "../core/model";
import { withGroups } from "../core/ops";
import { isRef } from "../core/refs";
import { needs, resolveNodes, tokenEdit } from "../core/resolve";
import type { Component, Context, Element, Layer, Resolved } from "../core/types";
import { useFonts, useLoaded } from "./assets";
import { Dock } from "./Dock";
import { onControl } from "./keys";
import { SpecNode } from "./SpecNode";
import type { LayerEditor } from "./store";
import { InlineText } from "./InlineText";
import { useSnapping } from "./snapping";

const BLUE = "#2f6fed";
const MAX_ZOOM = 8;
/** How much of the space between the panels a fitted picture or component takes, and the zoom
 * it stops at. */
const PICTURE_FIT = { share: 1, limit: 1 };
const PART_FIT = { share: 0.8, limit: 1.6 };
const FIT = { scale: 0, x: 0, y: 0 };

export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
interface View {
  scale: number;
  x: number;
  y: number;
}
type Size = { width: number; height: number };
type Changes = Record<string, Partial<Layer>>;
export type Box = { x: number; y: number; width: number; height: number };

function useSize(ref: RefObject<HTMLDivElement | null>): Size {
  const [size, setSize] = useState<Size>({ width: 800, height: 600 });
  useLayoutEffect(() => {
    const target = ref.current;
    if (!target) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/** The view, bounded as the prototype bounds it: the picture fitted between the floating
 * panels, zoom from fit to 800 %, and panning stops at the picture's edges (spec, *What the
 * image editor can do*). */
function useView(
  frame: Size,
  size: Size,
  insets: Insets,
  frameKey: string,
  { share, limit }: { share: number; limit: number },
) {
  const availW = Math.max(200, size.width - insets.left - insets.right);
  const availH = Math.max(200, size.height - insets.top - insets.bottom);
  const fitScale = Math.max(
    0.02,
    Math.min((availW * share) / frame.width, (availH * share) / frame.height, limit),
  );
  const clamp = (v: View): View => {
    const scale = Math.max(fitScale, Math.min(MAX_ZOOM, v.scale));
    const axis = (pos: number, len: number, start: number, avail: number) =>
      len <= avail
        ? start + (avail - len) / 2
        : Math.min(start, Math.max(start + avail - len, pos));
    return {
      scale,
      x: axis(v.x, frame.width * scale, insets.left, availW),
      y: axis(v.y, frame.height * scale, insets.top, availH),
    };
  };
  // Kept as asked, for this picture, and bounded as shown, so a resize re-bounds it. Scale 0
  // is "fit", and another picture starts fitted.
  const key = `${frameKey}|${frame.width}x${frame.height}`;
  const [asked, setAsked] = useState<{ key: string; view: View }>({ key, view: FIT });
  const view = clamp(asked.key === key ? asked.view : FIT);
  const setView = (next: View) => setAsked({ key, view: clamp(next) });
  const fit = () => setAsked({ key, view: FIT });
  const centre = { x: insets.left + availW / 2, y: insets.top + availH / 2 };
  const zoomBy = (factor: number, at = centre) => {
    const scale = Math.max(0.02, Math.min(MAX_ZOOM, view.scale * factor));
    setView({
      scale,
      x: at.x - ((at.x - view.x) / view.scale) * scale,
      y: at.y - ((at.y - view.y) / view.scale) * scale,
    });
  };
  const seen = (pos: number, len: number, start: number, avail: number): [number, number] => {
    const from = Math.max(0, (start - pos) / view.scale);
    return [from, Math.min(len, (start + avail - pos) / view.scale) - from];
  };
  const [x, width] = seen(view.x, frame.width, insets.left, availW);
  const [y, height] = seen(view.y, frame.height, insets.top, availH);
  return { view, setView, fit, zoomBy, visible: { x, y, width, height } };
}

function useSpaceHeld(): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || onControl(document.activeElement)) return;
      setHeld(true);
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => e.code === "Space" && setHeld(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);
  return held;
}

/** Whether one of the attributes follows a reference, which a handle can't change. */
function follows(layer: Layer, keys: string[]): boolean {
  const own = layer as unknown as Record<string, unknown>;
  return keys.some((key) => isRef(own[key]));
}

/** Whether the selection can be turned: several layers turn around one centre, so they move. */
const turns = (layers: Layer[]) =>
  !layers.some((l) => follows(l, layers.length > 1 ? ["rotation", "x", "y"] : ["rotation"]));

/** The transform handles a selection gets (the prototype's): corners only where a side handle
 * would distort (a copy, art, curved text), wrap-width sides on a straight text, and none when
 * the size or the place it would change follows a reference. */
function anchorsFor(layers: Layer[]): string[] {
  if (layers.some((layer) => follows(layer, ["x", "y", "width", "height", "fontSize"]))) return [];
  const corners = ["top-left", "top-right", "bottom-left", "bottom-right"];
  const only = layers.length === 1 ? layers[0] : undefined;
  if (only?.type === "component" || only?.type === "art") return corners;
  if (only?.type === "text") {
    return Math.abs(numberOf(only, "arc", 0)) >= 1
      ? corners
      : [...corners, "middle-left", "middle-right"];
  }
  return [...corners, "top-center", "middle-left", "middle-right", "bottom-center"];
}

/** What a drag or a transform did to `node`, as attribute changes (the prototype's
 * `writeBack`): copies keep one scale, a text its font size and wrap width, anything else its
 * width and height. Sizes come from what's drawn. */
function changesOf(node: Konva.Node, el: Resolved): Partial<Layer> {
  const sx = node.scaleX();
  const sy = node.scaleY();
  const base = { x: node.x(), y: node.y(), rotation: node.rotation() };
  if (el.type === "group") return { ...base, scale: Math.round(sx * 1000) / 1000 };
  const ownX = numberOf(el, "scaleX", 1);
  const ownY = numberOf(el, "scaleY", 1);
  node.scaleX(ownX);
  node.scaleY(ownY);
  if (el.type === "text") {
    // A curved text's node is a path, whose width isn't the layer's.
    const drawn = node instanceof Konva.Text ? node.width() : numberOf(el, "width");
    return {
      ...base,
      fontSize: Math.max(6, Math.round(numberOf(el, "fontSize") * (sy / ownY) * 10) / 10),
      width: Math.max(40, Math.round(drawn * (sx / ownX))),
    };
  }
  return {
    ...base,
    width: Math.max(8, Math.round(numberOf(el, "width") * Math.abs(sx / ownX))),
    height: Math.max(8, Math.round(numberOf(el, "height") * Math.abs(sy / ownY))),
  };
}

/** Leaves out an attribute bound to a reference: it follows its value, not the drag. */
function literalOnly(layer: Layer, changes: Partial<Layer>): Partial<Layer> {
  const own = layer as unknown as Record<string, unknown>;
  return Object.fromEntries(Object.entries(changes).filter(([key]) => !isRef(own[key])));
}

export interface CanvasProps {
  editor: LayerEditor;
  components: Component[];
  context: Context;
  /** The mockup's scene, drawn under the layers (technical design, *Editor UI*). */
  background?: string;
  size: Size;
  load: LoadImage;
  insets: Insets;
  frameKey: string;
  /** Kept at the part of the picture on screen, where the panel's new layers go. */
  visible: RefObject<Box>;
}

/** The image editor's stage and its floating controls. A component being defined shows its
 * parts as the layers, on a chequered canvas. */
export function Canvas(props: CanvasProps) {
  const { editor, components, context, background, size: frame, load } = props;
  const state = useSyncExternalStore(editor.subscribe, editor.snapshot);
  const { layers, selection, tool, editing, component: draft } = state;
  const wrap = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const content = useRef<Konva.Group>(null);
  const transformer = useRef<Konva.Transformer>(null);
  const nodes = useRef(new Map<string, Konva.Group | Konva.Shape>());
  const size = useSize(wrap);
  const { view, setView, fit, zoomBy, visible } = useView(
    frame,
    size,
    props.insets,
    props.frameKey,
    draft ? PART_FIT : PICTURE_FIT,
  );
  useImperativeHandle(props.visible, () => visible);
  const snapping = useSnapping(frame, view.scale);
  const panning = useSpaceHeld();
  const scene = useLoaded(background, load);

  const resolved = useMemo(
    () => resolveNodes(layers, components, context, draft ? { draft } : {}),
    [layers, components, context, draft],
  );
  const fonts = useFonts(needs(resolved).fonts);
  const resolvedById = useMemo(() => new Map(resolved.map((r) => [r.id, r])), [resolved]);
  const specs = useMemo(
    () =>
      describeScene(
        { ...(background ? { background } : {}), size: frame, nodes: resolved },
        { placeholders: true },
      ),
    [background, frame, resolved],
  );

  useEffect(() => {
    const t = transformer.current;
    if (!t) return;
    t.nodes(
      editing
        ? []
        : selection.flatMap((id) => nodes.current.get(id) ?? []).filter((n) => n.getStage()),
    );
    t.getLayer()?.batchDraw();
  });

  const box = (node: Konva.Node): Box =>
    node.getClientRect({
      ...(content.current ? { relativeTo: content.current } : {}),
      skipShadow: true,
    });

  const writeBack = () => {
    const changes: Changes = {};
    for (const id of selection) {
      const node = nodes.current.get(id);
      const el = resolvedById.get(id);
      const layer = layers.find((l) => l.id === id);
      if (node && el && layer) changes[id] = literalOnly(layer, changesOf(node, el));
    }
    editor.change(changes);
  };

  // A straight text's side handles change its wrap width, not its scale (like tldraw).
  const onTransform = (e: Konva.KonvaEventObject<Event>) => {
    const node = e.target;
    const anchor = transformer.current?.getActiveAnchor();
    if (!(node instanceof Konva.Text) || (anchor !== "middle-left" && anchor !== "middle-right"))
      return;
    node.width(Math.max(40, node.width() * node.scaleX()));
    node.scaleX(1);
    node.offsetX(node.width() / 2);
    node.offsetY(node.height() / 2);
  };

  const pointer = () => {
    const p = stageRef.current?.getPointerPosition() ?? { x: 0, y: 0 };
    return { x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale, sx: p.x, sy: p.y };
  };
  const drag = useRef<
    | { kind: "pan"; sx: number; sy: number; view: View }
    | { kind: "marquee"; x: number; y: number; moved: boolean; additive: boolean }
    | { kind: "shape"; x: number; y: number; moved: boolean }
    | null
  >(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const addText = (at = within(visible)) =>
    editor.add(
      [
        newText(
          {
            text: "Your text",
            fontWeight: 700,
            ...(draft ? { fontSize: 60, width: 400 } : { fontSize: 110 }),
          },
          at,
        ),
      ],
      {
        edit: true,
      },
    );

  const place = (event: MouseEvent) => {
    const p = pointer();
    if (p.x < 0 || p.y < 0 || p.x > frame.width || p.y > frame.height) return true;
    if (tool === "text") {
      event.preventDefault();
      addText({ x: p.x, y: p.y });
      return true;
    }
    if (tool !== "shape") return false;
    drag.current = { kind: "shape", x: p.x, y: p.y, moved: false };
    return true;
  };

  const onStageDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const p = pointer();
    if (panning || e.evt.button === 1) {
      drag.current = { kind: "pan", sx: p.sx, sy: p.sy, view };
      return;
    }
    if (place(e.evt)) return;
    const empty =
      e.target === stageRef.current || ["background", "frame"].includes(e.target.name());
    if (!empty || tool !== "select") return;
    drag.current = { kind: "marquee", x: p.x, y: p.y, moved: false, additive: e.evt.shiftKey };
    if (!e.evt.shiftKey) editor.select([]);
  };
  const onStageMove = () => {
    const d = drag.current;
    if (!d) return;
    const p = pointer();
    if (d.kind === "pan") {
      setView({ ...d.view, x: d.view.x + p.sx - d.sx, y: d.view.y + p.sy - d.sy });
      return;
    }
    d.moved = d.moved || Math.hypot(p.x - d.x, p.y - d.y) * view.scale > 4;
    setMarquee({
      x: Math.min(d.x, p.x),
      y: Math.min(d.y, p.y),
      width: Math.abs(p.x - d.x),
      height: Math.abs(p.y - d.y),
    });
  };
  const letGo = useEffectEvent(() => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (d.kind === "shape") {
      editor.add([shapeAt(state.shape, d, marquee, draft ? partScale(frame) : 1)]);
    }
    if (d.kind === "marquee" && d.moved && marquee) {
      const hit = layers
        .filter((l) => {
          const node = nodes.current.get(l.id);
          return node !== undefined && Konva.Util.haveIntersection(marquee, box(node));
        })
        .map((l) => l.id);
      const picked = withGroups(hit, layers);
      editor.select(d.additive ? [...new Set([...selection, ...picked])] : picked);
    }
    setMarquee(null);
  });
  // On window: the stage hears no release over the panel or outside the browser.
  useEffect(() => {
    window.addEventListener("mouseup", letGo);
    return () => window.removeEventListener("mouseup", letGo);
  }, []);
  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const p = stageRef.current?.getPointerPosition() ?? { x: 0, y: 0 };
    if (e.evt.ctrlKey || e.evt.metaKey) zoomBy(Math.exp(-e.evt.deltaY * 0.0025), p);
    else setView({ ...view, x: view.x - e.evt.deltaX, y: view.y - e.evt.deltaY });
  };

  const handlersFor = (spec: Spec): Record<string, unknown> => {
    const id = String(spec.attrs.id);
    const layer = layers.find((l) => l.id === id);
    if (!layer) return { listening: false };
    const selectable = !panning && tool === "select";
    return {
      draggable: selectable && !(isRef(layer.x) || isRef(layer.y)),
      listening: true,
      onMouseDown: (e: Konva.KonvaEventObject<MouseEvent>) => {
        if (!selectable) return;
        e.cancelBubble = true;
        const ids = withGroups([id], layers);
        if (e.evt.shiftKey)
          editor.select(
            selection.includes(id)
              ? selection.filter((x) => !ids.includes(x))
              : [...new Set([...selection, ...ids])],
          );
        else if (!selection.includes(id)) editor.select(ids);
      },
      onDragMove: (event: Konva.KonvaEventObject<MouseEvent>) => {
        if (selection.length !== 1) return;
        const node = event.target;
        const others = layers
          .flatMap((other) => (other.id === id ? [] : (nodes.current.get(other.id) ?? [])))
          .map(box);
        snapping.snap(node, box(node), others);
      },
      onDragEnd: () => {
        snapping.clear();
        writeBack();
      },
      onTransform,
      onTransformEnd: writeBack,
      onDblClick: (event: Konva.KonvaEventObject<MouseEvent>) => {
        if (layer.groupId && (selection.length !== 1 || selection[0] !== id))
          return editor.select([id]);
        if (layer.type === "text") return editor.editText({ id });
        if (layer.type !== "component") return;
        let child: Konva.Node = event.target;
        let parent = child.getParent();
        while (parent && parent.id() !== id) {
          child = parent;
          parent = child.getParent();
        }
        const definition = components
          .find((c) => c.id === layer.component)
          ?.elements.find((c) => c.id === child.name());
        if (
          definition?.type === "text" &&
          tokenEdit(String(definition.text), String(definition.text).replace(/\{var\.[^}]+\}/, ""))
        )
          editor.editText({ id, child: definition.id });
      },
    };
  };

  const cursor = panning
    ? "grab"
    : (({ text: "text", shape: "crosshair" } as Record<string, string>)[tool] ?? "default");
  const only = selection.flatMap((id) => layers.find((l) => l.id === id) ?? []);
  const editLayer = layers.find((layer) => layer.id === editing?.id);
  const editTop = resolvedById.get(editing?.id ?? "");
  const editElement =
    editTop?.type === "group"
      ? editTop.children.find((child) => child.id === `${editing?.id}/${editing?.child}`)
      : editTop;
  const startText = String(
    (editing?.child ? editElement : (editLayer as Element | undefined))?.text ?? "",
  );
  const finishText = (value: string) => {
    if (value === startText) {
      editor.editText(null);
      return;
    }
    if (editLayer?.type === "component") {
      const child = components
        .find((c) => c.id === editLayer.component)
        ?.elements.find((c) => c.id === editing?.child);
      const change = tokenEdit(String(child?.text ?? ""), value);
      if (!change) return "Keep the fixed words and change only the variable text.";
      editor.setValue(editLayer.id, change.name, change.value);
    } else if (editLayer) {
      if (value.trim()) editor.change({ [editLayer.id]: { text: value } });
      else editor.removeLayers([editLayer.id]);
    }
    editor.editText(null);
  };

  return (
    <div
      className="layer-canvas absolute inset-0 overflow-hidden"
      ref={wrap}
      style={{ cursor }}
      data-scale={view.scale}
      data-x={view.x}
      data-y={view.y}
      data-base={background}
      data-ready={(!background || scene?.src === background) && view.scale > 0}
    >
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        onMouseDown={onStageDown}
        onMouseMove={onStageMove}
        onWheel={onWheel}
      >
        <KonvaLayer key={fonts}>
          <Group ref={content} x={view.x} y={view.y} scaleX={view.scale} scaleY={view.scale}>
            {draft ? (
              <Chequers size={frame} scale={view.scale} />
            ) : (
              <Rect
                name="frame"
                width={frame.width}
                height={frame.height}
                fill="#ffffff"
                shadowColor="#1b1a17"
                shadowOpacity={0.14}
                shadowBlur={40}
                shadowOffset={{ x: 0, y: 12 }}
              />
            )}
            {specs.map((spec) =>
              spec.attrs.locked ? (
                <SpecNode
                  key="background"
                  spec={{ ...spec, attrs: { ...spec.attrs, listening: true } }}
                  load={load}
                />
              ) : (
                <SpecNode
                  key={String(spec.attrs.id)}
                  spec={
                    editing && editing.id === spec.attrs.id
                      ? hideEditing(spec, editing.child)
                      : spec
                  }
                  load={load}
                  handlers={handlersFor(spec)}
                  nodeRef={(n) => {
                    if (n) nodes.current.set(String(spec.attrs.id), n);
                    else nodes.current.delete(String(spec.attrs.id));
                  }}
                />
              ),
            )}
            {marquee && (
              <Rect
                {...marquee}
                fill="rgba(47,111,237,0.08)"
                stroke={BLUE}
                strokeWidth={1 / view.scale}
                listening={false}
              />
            )}
            {snapping.guides.map((guide) => (
              <Line
                key={guide.axis}
                points={
                  guide.axis === "x"
                    ? [guide.at, 0, guide.at, frame.height]
                    : [0, guide.at, frame.width, guide.at]
                }
                stroke="#e5484d"
                strokeWidth={1 / view.scale}
                listening={false}
              />
            ))}
          </Group>
          <Transformer
            ref={transformer}
            enabledAnchors={anchorsFor(only)}
            rotateEnabled={turns(only)}
            keepRatio
            rotationSnaps={[0, 45, 90, 135, 180, 225, 270, 315]}
            rotationSnapTolerance={4}
            anchorSize={9}
            anchorCornerRadius={2.5}
            anchorStroke={BLUE}
            anchorFill="#ffffff"
            anchorStrokeWidth={1.25}
            borderStroke={BLUE}
            borderStrokeWidth={1.25}
            rotateAnchorOffset={26}
            padding={3}
            ignoreStroke
            flipEnabled={false}
            boundBoxFunc={(old, next) =>
              Math.abs(next.width) < 12 || Math.abs(next.height) < 12 ? old : next
            }
          />
        </KonvaLayer>
      </Stage>
      {editing && editElement && (
        <InlineText
          key={`${editing.id}/${editing.child ?? ""}`}
          target={() => {
            const node = nodes.current.get(editing.id);
            return editing.child && node instanceof Konva.Group
              ? node.findOne((n: Konva.Node) => n.name() === editing.child)
              : node;
          }}
          element={editElement}
          initial={startText}
          onDone={finishText}
        />
      )}
      <ZoomControls scale={view.scale} onZoom={zoomBy} onFit={fit} />
      <Dock editor={editor} state={state} onText={() => addText()} />
    </div>
  );
}

const CHEQUER = 16;

function chequers(): HTMLCanvasElement {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 2 * CHEQUER;
  const paint = tile.getContext("2d");
  if (paint) {
    paint.fillStyle = "#ffffff";
    paint.fillRect(0, 0, tile.width, tile.height);
    paint.fillStyle = "#eeece8";
    paint.fillRect(0, 0, CHEQUER, CHEQUER);
    paint.fillRect(CHEQUER, CHEQUER, CHEQUER, CHEQUER);
  }
  return tile;
}

/** A component's transparent canvas; the squares and the dashed edge keep their screen size. */
function Chequers({ size, scale }: { size: Size; scale: number }) {
  const [tile] = useState(chequers);
  return (
    <>
      <Rect
        name="frame"
        {...size}
        // Konva takes any canvas image source; its type names only the image element.
        fillPatternImage={tile as unknown as HTMLImageElement}
        fillPatternScale={{ x: 1 / scale, y: 1 / scale }}
      />
      <Rect
        {...size}
        stroke="#9aa6bf"
        strokeWidth={1 / scale}
        dash={[6 / scale, 5 / scale]}
        listening={false}
      />
    </>
  );
}

function shapeAt(
  shape: string,
  start: { x: number; y: number; moved: boolean },
  marquee: Box | null,
  scale: number,
) {
  const drawn = start.moved && marquee && marquee.width > 4 ? marquee : null;
  const at = drawn
    ? { x: drawn.x + drawn.width / 2, y: drawn.y + drawn.height / 2 }
    : { x: start.x, y: start.y };
  const minHeight = shape === "line" ? 24 : 8;
  const box = drawn
    ? { width: Math.round(drawn.width), height: Math.round(Math.max(minHeight, drawn.height)) }
    : undefined;
  const placed = newShape(shape, at, box);
  return box ? placed : scaled(placed, scale);
}

function hideEditing(spec: Spec, child?: string): Spec {
  if (!child) return { ...spec, attrs: { ...spec.attrs, opacity: 0 } };
  return {
    ...spec,
    children: (spec.children ?? []).map((part) =>
      part.attrs.name === child ? { ...part, attrs: { ...part.attrs, opacity: 0 } } : part,
    ),
  };
}

function ZoomControls({
  scale,
  onZoom,
  onFit,
}: {
  scale: number;
  onZoom: (factor: number) => void;
  onFit: () => void;
}) {
  return (
    <div className="editor-zoom">
      <IconButton label="Zoom out" onClick={() => onZoom(1 / 1.25)}>
        <MinusIcon aria-hidden="true" />
      </IconButton>
      <button
        type="button"
        className="min-w-[52px] rounded-sm px-1 text-sm tabular-nums text-ink-soft hover:bg-neutral-100"
        title="Fit the picture"
        onClick={onFit}
      >
        {Math.round(scale * 100)}%
      </button>
      <IconButton label="Zoom in" onClick={() => onZoom(1.25)}>
        <PlusIcon aria-hidden="true" />
      </IconButton>
    </div>
  );
}
