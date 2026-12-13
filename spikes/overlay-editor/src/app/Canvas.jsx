// SPIKE, throwaway. The editing canvas: selection, move/rotate/resize, snapping, marquee, pan/zoom
// and in-place text editing, around the shared description of the picture.
import Konva from "konva";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Group, Layer, Line, Rect, Stage, Transformer } from "react-konva";
import { describeScene } from "../core/describe.js";
import { SIZE, attrsOf, newShape, newText } from "../core/model.js";
import { isRef, refsIn } from "../core/refs.js";
import { needs, resolveNodes, tokenEdit } from "../core/resolve.js";
import { addNode, select, setVariable, update, withGroups } from "./actions.js";
import { ensureFonts, fontVersion, onFontsChange } from "./assets.js";
import { SpecNode } from "./SpecNode.jsx";
import { commit, ctxOf, get, inPreset, nodesIn, nodesOf, presetsOf, setEditorFlush, setUi, toast, useStore } from "./store.js";

export const canvasApi = { selectionBox: () => null, zoomBy: () => {}, fit: () => {}, getView: () => null, addText: () => {} };

const BLUE = "#2f6fed";

function useFonts() {
  const [v, setV] = useState(fontVersion());
  useEffect(() => onFontsChange(() => setV(fontVersion())), []);
  return v;
}

function useSize(ref) {
  const [size, setSize] = useState({ width: 800, height: 600 });
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ width: e.contentRect.width, height: e.contentRect.height }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

let checker = null;
function checkerPattern() {
  if (checker) return checker;
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d");
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 32, 32);
  g.fillStyle = "#eeece8";
  g.fillRect(0, 0, 16, 16);
  g.fillRect(16, 16, 16, 16);
  return (checker = c);
}

export default function Canvas() {
  const wrap = useRef(null);
  const stageRef = useRef(null);
  const content = useRef(null);
  const tr = useRef(null);
  const refs = useRef(new Map());
  const size = useSize(wrap);
  const fontsV = useFonts();

  const mode = useStore((s) => s.ui.mode);
  const imageKey = useStore((s) => s.ui.imageKey);
  const previewKey = useStore((s) => s.ui.previewKey);
  const tool = useStore((s) => s.ui.tool);
  const selection = useStore((s) => s.ui.selection);
  const editing = useStore((s) => s.ui.editing);
  const uiView = useStore((s) => s.ui.view);
  const doc = useStore((s) => s.doc);
  const listings = useStore((s) => s.listings);

  const s = get();
  const preset = inPreset(s);
  const frame = preset ? { width: doc.draft.width, height: doc.draft.height } : { width: SIZE, height: SIZE };
  // The preset editor shows the preset with its defaults, filled from its preview image's listing.
  const ctx = ctxOf(s);
  const nodes = nodesOf(s);
  const presets = presetsOf(s);

  const resolved = useMemo(
    () => resolveNodes(nodes, presets, ctx, { draft: preset ? doc.draft : null }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nodes, presets, ctx?.image?.key, preset, doc.draft, doc.fields, listings],
  );
  const resolvedById = useMemo(() => new Map(resolved.map((r) => [r.id, r])), [resolved]);

  useEffect(() => {
    ensureFonts(needs(resolved).fonts);
  }, [resolved]);

  // ---- view: a bounded artboard. The picture is fitted into the space between the floating
  // panels; zoom goes from fit up to 800 %, and panning stops at the picture's edges. ----
  const insets = {
    left: uiView === "presets" ? 280 : preset ? 40 : 112,
    right: 384,
    top: preset ? 96 : 64,
    bottom: 136,
  };
  const availW = Math.max(200, size.width - insets.left - insets.right);
  const availH = Math.max(200, size.height - insets.top - insets.bottom);
  const k = preset ? 0.8 : 1;
  const fitScale = Math.max(0.05, Math.min((availW * k) / frame.width, (availH * k) / frame.height, preset ? 1.6 : 1));
  const clampView = (v) => {
    const scale = Math.max(fitScale, Math.min(8, v.scale));
    // Smaller than the space: centred, no panning. Larger: its edges can't come inside the space.
    const axis = (pos, len, start, avail) => (len <= avail ? start + (avail - len) / 2 : Math.min(start, Math.max(start + avail - len, pos)));
    return { scale, x: axis(v.x, frame.width * scale, insets.left, availW), y: axis(v.y, frame.height * scale, insets.top, availH) };
  };
  const clampRef = useRef(clampView);
  clampRef.current = clampView;
  const [view, setRawView] = useState({ scale: 0.3, x: 0, y: 0 });
  const setView = useCallback((next) => setRawView((v) => clampRef.current(typeof next === "function" ? next(v) : next)), []);
  const fit = useCallback(() => setView({ scale: 0, x: 0, y: 0 }), [setView]);
  const frameKey = preset ? `p:${doc.draft.id}` : `i:${imageKey}`;
  useLayoutEffect(fit, [frameKey, size.width, size.height, uiView, frame.width, frame.height]); // eslint-disable-line react-hooks/exhaustive-deps

  canvasApi.fit = fit;
  canvasApi.selectionBox = () => {
    const boxes = get()
      .ui.selection.map((id) => refs.current.get(id))
      .filter(Boolean)
      .map((n) => n.getClientRect({ relativeTo: content.current, skipShadow: true }));
    if (!boxes.length) return null;
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
  };
  canvasApi.getView = () => view;
  canvasApi.zoomBy = (f) =>
    setView((v) => {
      const cx = insets.left + availW / 2;
      const cy = insets.top + availH / 2;
      const scale = Math.max(0.05, Math.min(8, v.scale * f));
      return { scale, x: cx - ((cx - v.x) / v.scale) * scale, y: cy - ((cy - v.y) / v.scale) * scale };
    });
  // The dock's Text button: a "Your text" in the middle of what's on screen, already being edited.
  canvasApi.addText = () => {
    const cx = (insets.left + availW / 2 - view.x) / view.scale;
    const cy = (insets.top + availH / 2 - view.y) / view.scale;
    const at = { x: Math.max(0, Math.min(frame.width, cx)), y: Math.max(0, Math.min(frame.height, cy)) };
    addNode(newTextAt(at, preset), { edit: true });
  };

  // ---- the picture ----
  const specs = useMemo(() => {
    const background = preset ? null : ctx?.image?.src;
    const all = describeScene({ background, size: frame, nodes: resolved }, { placeholders: true });
    if (!editing) return all;
    return all.map((spec) => {
      if (spec.attrs.id !== editing.id) return spec;
      if (!editing.child) return { ...spec, attrs: { ...spec.attrs, opacity: 0 } };
      return { ...spec, children: spec.children.map((c) => (c.attrs.name === editing.child ? { ...c, attrs: { ...c.attrs, opacity: 0 } } : c)) };
    });
  }, [resolved, preset, ctx?.image?.src, frame.width, frame.height, editing]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- selection → transformer ----
  const selectedNodes = selection.map((id) => nodes.find((n) => n.id === id)).filter(Boolean);
  useEffect(() => {
    const t = tr.current;
    if (!t) return;
    const list = editing ? [] : selection.map((id) => refs.current.get(id)).filter((n) => n && n.getStage());
    t.nodes(list);
    t.getLayer()?.batchDraw();
  });

  const single = selectedNodes.length === 1 ? selectedNodes[0] : null;
  const arc = single?.type === "text" && Math.abs(single.arc ?? 0) >= 1;
  const anchors =
    single?.type === "instance" || single?.type === "art" || arc
      ? ["top-left", "top-right", "bottom-left", "bottom-right"]
      : single?.type === "text"
        ? ["top-left", "top-right", "bottom-left", "bottom-right", "middle-left", "middle-right"]
        : ["top-left", "top-center", "top-right", "middle-left", "middle-right", "bottom-left", "bottom-center", "bottom-right"];

  // ---- snapping while dragging one node ----
  const [guides, setGuides] = useState([]);
  const snap = (node) => {
    if (selection.length > 1) return;
    const tol = 7 / view.scale;
    const box = node.getClientRect({ relativeTo: content.current, skipShadow: true });
    const xs = [0, frame.width / 2, frame.width];
    const ys = [0, frame.height / 2, frame.height];
    for (const n of nodes) {
      if (n.id === node.id()) continue;
      const other = refs.current.get(n.id);
      if (!other) continue;
      const b = other.getClientRect({ relativeTo: content.current, skipShadow: true });
      xs.push(b.x + b.width / 2);
      ys.push(b.y + b.height / 2);
    }
    const found = [];
    const try1 = (edges, lines, axis) => {
      let best = null;
      for (const e of edges) for (const l of lines) if (Math.abs(e.v - l) < tol && (!best || Math.abs(e.v - l) < Math.abs(best.d))) best = { d: l - e.v, l };
      if (best) {
        node[axis](node[axis]() + best.d);
        found.push({ axis, at: best.l });
      }
    };
    try1([{ v: box.x }, { v: box.x + box.width / 2 }, { v: box.x + box.width }], xs, "x");
    try1([{ v: box.y }, { v: box.y + box.height / 2 }, { v: box.y + box.height }], ys, "y");
    setGuides(found);
  };

  // ---- writing node changes back ----
  const writeBack = () => {
    const changes = new Map();
    for (const id of selection) {
      const node = refs.current.get(id);
      const own = nodes.find((n) => n.id === id);
      // Sizes come from what's drawn; attributes bound to a reference keep their reference.
      const el = resolvedById.get(id);
      if (!node || !own || !el) continue;
      const sx = node.scaleX();
      const sy = node.scaleY();
      const base = { x: node.x(), y: node.y(), rotation: node.rotation() };
      if (el.type === "group") {
        changes.set(id, { ...base, scale: Math.round(sx * 1000) / 1000 });
        continue;
      }
      if (el.type === "text") {
        const kx = sx / (el.scaleX ?? 1);
        const ky = sy / (el.scaleY ?? 1);
        changes.set(id, { ...base, fontSize: Math.max(6, Math.round(el.fontSize * ky * 10) / 10), width: Math.max(40, Math.round(node.width() === el.width ? el.width * kx : node.width() * kx)) });
        node.scaleX(el.scaleX ?? 1);
        node.scaleY(el.scaleY ?? 1);
      } else {
        const kx = Math.abs(sx / (el.scaleX ?? 1));
        const ky = Math.abs(sy / (el.scaleY ?? 1));
        changes.set(id, { ...base, width: Math.max(8, Math.round(el.width * kx)), height: Math.max(8, Math.round(el.height * ky)) });
        node.scaleX(el.scaleX ?? 1);
        node.scaleY(el.scaleY ?? 1);
      }
    }
    const bound = [];
    commit((d) => {
      for (const n of nodesIn(d)) {
        if (!changes.has(n.id)) continue;
        for (const [k, v] of Object.entries(changes.get(n.id))) {
          if (isRef(n[k])) {
            if (Math.abs((resolvedById.get(n.id)?.[k] ?? v) - v) > 0.5) bound.push(k);
          } else n[k] = v;
        }
      }
    });
    if (bound.length) toast(`${[...new Set(bound)].join(", ")} ${bound.length === 1 ? "follows" : "follow"} a reference. Unbind it in the panel to change it here.`);
  };

  // Text side handles change the wrap width, not the scale (like tldraw).
  const onTransform = (e) => {
    const node = e.target;
    const anchor = tr.current?.getActiveAnchor();
    if (node.className === "Text" && (anchor === "middle-left" || anchor === "middle-right")) {
      node.width(Math.max(40, node.width() * node.scaleX()));
      node.scaleX(1);
      node.offsetX(node.width() / 2);
      node.offsetY(node.height() / 2);
    }
  };

  // ---- pointer: select, marquee, pan, text tool ----
  const pointer = () => {
    const p = stageRef.current.getPointerPosition();
    return { x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale, sx: p.x, sy: p.y };
  };
  const drag = useRef(null);
  const [marquee, setMarquee] = useState(null);
  const [spaceDown, setSpaceDown] = useState(false);
  useEffect(() => {
    const down = (e) => {
      if (e.code === "Space" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) {
        setSpaceDown(true);
        e.preventDefault();
      }
    };
    const up = (e) => e.code === "Space" && setSpaceDown(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);
  const panning = spaceDown;

  const onStageDown = (e) => {
    const p = pointer();
    if (panning || e.evt.button === 1) {
      drag.current = { kind: "pan", sx: p.sx, sy: p.sy, view };
      return;
    }
    const onEmpty = e.target === stageRef.current || e.target.name() === "background" || e.target.name() === "frame";
    if (tool === "text") {
      if (p.x < 0 || p.y < 0 || p.x > frame.width || p.y > frame.height) return;
      e.evt.preventDefault();
      addNode(newTextAt({ x: p.x, y: p.y }, preset, ""), { edit: true });
      return;
    }
    if (tool === "shape") {
      if (p.x < 0 || p.y < 0 || p.x > frame.width || p.y > frame.height) return;
      drag.current = { kind: "shape", x: p.x, y: p.y, moved: false };
      return;
    }
    if (onEmpty && tool === "select") {
      drag.current = { kind: "marquee", x: p.x, y: p.y, moved: false, additive: e.evt.shiftKey };
      if (!e.evt.shiftKey) select([]);
    }
  };
  const onStageMove = () => {
    const d = drag.current;
    if (!d) return;
    const p = pointer();
    if (d.kind === "pan") setView({ ...d.view, x: d.view.x + p.sx - d.sx, y: d.view.y + p.sy - d.sy });
    if (d.kind === "marquee" || d.kind === "shape") {
      d.moved = d.moved || Math.hypot(p.x - d.x, p.y - d.y) * view.scale > 4;
      setMarquee({ x: Math.min(d.x, p.x), y: Math.min(d.y, p.y), width: Math.abs(p.x - d.x), height: Math.abs(p.y - d.y) });
    }
  };
  const onStageUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === "marquee" && d.moved && marquee) {
      const hit = nodes
        .filter((n) => {
          const node = refs.current.get(n.id);
          return node && Konva.Util.haveIntersection(marquee, node.getClientRect({ relativeTo: content.current, skipShadow: true }));
        })
        .map((n) => n.id);
      const all = withGroups(hit, nodes);
      select(d.additive ? [...new Set([...get().ui.selection, ...all])] : all);
    }
    if (d?.kind === "shape") {
      // A click drops the shape at its own size; a drag draws its box.
      const kind = get().ui.shapeKind ?? "rect";
      const box = d.moved && marquee && marquee.width > 4 ? marquee : null;
      const scale = preset ? Math.min(1, Math.min(frame.width, frame.height) / 900) : 1;
      const at = box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : { x: d.x, y: d.y };
      const fresh = newShape(kind, at);
      const size = box ? { width: Math.round(box.width), height: Math.round(kind === "line" ? Math.max(24, box.height) : box.height) } : { width: Math.round(fresh.width * scale), height: Math.round(fresh.height * scale) };
      addNode({ ...fresh, ...size });
    }
    setMarquee(null);
  };
  const onWheel = (e) => {
    e.evt.preventDefault();
    const p = stageRef.current.getPointerPosition();
    if (e.evt.ctrlKey || e.evt.metaKey) {
      const k = Math.exp(-e.evt.deltaY * 0.0025);
      setView((v) => {
        const scale = Math.max(0.05, Math.min(8, v.scale * k));
        return { scale, x: p.x - ((p.x - v.x) / v.scale) * scale, y: p.y - ((p.y - v.y) / v.scale) * scale };
      });
    } else setView((v) => ({ ...v, x: v.x - e.evt.deltaX, y: v.y - e.evt.deltaY }));
  };

  // ---- per-node handlers ----
  const handlersFor = (spec) => {
    const id = spec.attrs.id;
    const el = nodes.find((n) => n.id === id);
    if (!el) return { listening: false };
    const selectable = tool === "select" && !panning;
    return {
      draggable: selectable && !editing && !(isRef(el.x) || isRef(el.y)),
      listening: true,
      onMouseDown: (e) => {
        if (!selectable) return;
        e.cancelBubble = true;
        // A click on a grouped element picks its whole group; a double-click goes inside it.
        const cur = get().ui.selection;
        const ids = withGroups([id], nodes);
        if (e.evt.shiftKey) select(cur.includes(id) ? cur.filter((x) => !ids.includes(x)) : [...new Set([...cur, ...ids])]);
        else if (!cur.includes(id)) select(ids);
      },
      onDragMove: (e) => snap(e.target),
      onDragEnd: () => {
        setGuides([]);
        writeBack();
      },
      onTransform,
      onTransformEnd: writeBack,
      onDblClick: (e) => startEdit(el, e.target),
      onDblTap: (e) => startEdit(el, e.target),
    };
  };

  const startEdit = (el, target) => {
    const cur = get().ui.selection;
    if (el.groupId && !(cur.length === 1 && cur[0] === el.id)) return select([el.id]);
    if (el.type === "text") return setUi({ editing: { id: el.id }, selection: [el.id] });
    if (el.type !== "instance") return;
    const p = presets.find((x) => x.id === el.preset);
    let t = target;
    while (t && t.getParent() && t.getParent().id() !== el.id) t = t.getParent();
    const child = p?.elements.find((c) => c.id === t?.name());
    if (!child) return;
    if (child.type !== "text") {
      const used = attrsOf(child.type).flatMap((a) => refsIn(child[a.key])).find((r) => r.startsWith("var."));
      const v = used && p.variables.find((x) => `var.${x.name}` === used);
      return toast(v ? `Change "${v.label}" in the panel` : "This part is fixed in the preset. Use Edit freely to change it.");
    }
    const names = refsIn(child.text);
    if (names.length === 1) return setUi({ editing: { id: el.id, child: child.id }, selection: [el.id] });
    toast(names.length ? "Change these values in the panel" : "This text is fixed in the preset. Use Edit freely or Edit preset to change it.");
  };

  // ---- text editing overlay ----
  const editingNode = editing ? refs.current.get(editing.id) : null;
  const editTarget = editingNode && editing.child ? editingNode.findOne((n) => n.name() === editing.child) : editingNode;
  const editEl = editing ? nodes.find((n) => n.id === editing.id) : null;
  const editPreset = editEl?.type === "instance" ? presets.find((p) => p.id === editEl.preset) : null;
  const editChild = editPreset?.elements.find((c) => c.id === editing?.child);

  // The Konva node for a just-added text only exists after this render commits: render once more.
  const [, bumpEditor] = useState(0);
  useLayoutEffect(() => {
    if (editing && !editTarget && refs.current.get(editing.id)) bumpEditor((n) => n + 1);
  });

  const style = useMemo(() => {
    if (!editTarget || !editEl) return null;
    const top = resolvedById.get(editEl.id);
    const textEl = (editChild ? top?.children?.find((c) => c.id === `${editEl.id}/${editChild.id}`) : top) ?? editEl;
    const abs = editTarget.getAbsoluteTransform().decompose();
    const centre = editTarget.getAbsoluteTransform().point({ x: editTarget.offsetX(), y: editTarget.offsetY() });
    const isPath = editTarget.className === "TextPath";
    const scale = abs.scaleX;
    const width = (isPath ? textEl.width : editTarget.width()) * scale;
    return {
      left: centre.x,
      top: centre.y,
      width,
      transform: `translate(-50%, -50%) rotate(${abs.rotation}deg)`,
      fontFamily: `'${textEl.fontFamily}'`,
      fontWeight: Number(textEl.fontWeight) >= 600 ? 700 : 400,
      fontSize: textEl.fontSize * scale,
      lineHeight: textEl.lineHeight ?? 1.15,
      letterSpacing: (textEl.letterSpacing ?? 0) * scale,
      textAlign: isPath ? "center" : textEl.align ?? "center",
      color: textEl.fill,
    };
  }, [editTarget, editEl, editChild, view, fontsV]); // eslint-disable-line react-hooks/exhaustive-deps

  const initialText = useMemo(() => {
    if (!editEl) return "";
    if (editChild) return resolvedById.get(editEl.id)?.children?.find((c) => c.id === `${editEl.id}/${editChild.id}`)?.text ?? "";
    return editEl.text;
  }, [editing?.id, editing?.child]); // eslint-disable-line react-hooks/exhaustive-deps

  const finishEdit = (value) => {
    const cur = get().ui.editing;
    if (!cur) return;
    setUi({ editing: null });
    if (editChild) {
      const change = tokenEdit(editChild.text, value);
      if (!change) return toast("Only the variable part of this text can change here. Use Edit freely to change the rest.");
      setVariable(editEl.id, change.name, change.value, false);
      return;
    }
    if (!value.trim()) {
      commit((d) => {
        const list = nodesIn(d);
        const i = list.findIndex((n) => n.id === cur.id);
        if (i >= 0) list.splice(i, 1);
      });
      select([]);
      return;
    }
    if (value !== editEl.text) update([cur.id], { text: value });
  };

  const finishRef = useRef(finishEdit);
  finishRef.current = finishEdit;

  const cursor = panning ? (drag.current?.kind === "pan" ? "grabbing" : "grab") : tool === "text" ? "text" : tool === "shape" ? "crosshair" : "default";
  const frameName = preset ? "frame" : "frame";

  return (
    <div className="canvas" ref={wrap} style={{ cursor }}>
      <Stage ref={stageRef} width={size.width} height={size.height} onMouseDown={onStageDown} onMouseMove={onStageMove} onMouseUp={onStageUp} onWheel={onWheel}>
        <Layer key={fontsV}>
          <Group ref={content} x={view.x} y={view.y} scaleX={view.scale} scaleY={view.scale}>
            {preset ? (
              <>
                <Rect name={frameName} width={frame.width} height={frame.height} fillPatternImage={checkerPattern()} fillPatternScale={{ x: 1 / view.scale, y: 1 / view.scale }} />
                <Rect width={frame.width} height={frame.height} stroke="#9aa6bf" strokeWidth={1 / view.scale} dash={[6 / view.scale, 5 / view.scale]} listening={false} />
              </>
            ) : (
              <Rect name={frameName} width={frame.width} height={frame.height} fill="#ffffff" shadowColor="#1b1a17" shadowOpacity={0.14} shadowBlur={40} shadowOffset={{ x: 0, y: 12 }} cornerRadius={4 / view.scale} />
            )}
            {specs.map((spec) =>
              spec.attrs.locked ? (
                <SpecNode key={spec.attrs.id} spec={{ ...spec, attrs: { ...spec.attrs, listening: true } }} />
              ) : (
                <SpecNode
                  key={spec.attrs.id}
                  spec={spec}
                  handlers={handlersFor(spec)}
                  nodeRef={(n) => {
                    if (n) refs.current.set(spec.attrs.id, n);
                    else refs.current.delete(spec.attrs.id);
                  }}
                />
              ),
            )}
            {guides.map((g, i) => (
              <Line
                key={i}
                points={g.axis === "x" ? [g.at, -4000, g.at, 8000] : [-4000, g.at, 8000, g.at]}
                stroke="#e5484d"
                strokeWidth={1 / view.scale}
                listening={false}
              />
            ))}
            {marquee && <Rect {...marquee} fill="rgba(47,111,237,0.08)" stroke={BLUE} strokeWidth={1 / view.scale} listening={false} />}
          </Group>
          <Transformer
            ref={tr}
            enabledAnchors={anchors}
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
            rotateAnchorCursor="grab"
            padding={3}
            ignoreStroke
            flipEnabled={false}
            boundBoxFunc={(oldBox, newBox) => (Math.abs(newBox.width) < 12 || Math.abs(newBox.height) < 12 ? oldBox : newBox)}
          />
        </Layer>
      </Stage>
      {editing && style && (
        <TextEditor key={`${editing.id}/${editing.child ?? ""}`} style={style} initial={initialText} onDone={(v) => finishRef.current(v)} placeholder={editChild ? "" : "Type something"} />
      )}
    </div>
  );
}

function newTextAt(at, preset, text = "Your text") {
  return newText({ text, fontFamily: "Montserrat", fontWeight: 700, fontSize: preset ? 60 : 110, width: preset ? 400 : 900 }, at);
}

function TextEditor({ style, initial, onDone, placeholder }) {
  const ref = useRef(null);
  const done = useRef(false);
  const fitHeight = () => {
    const t = ref.current;
    if (!t) return;
    t.style.height = "0px";
    t.style.height = `${t.scrollHeight}px`;
  };
  useLayoutEffect(() => {
    const t = ref.current;
    t.value = initial;
    fitHeight();
    t.focus();
    t.select();
    requestAnimationFrame(() => document.activeElement !== t && t.focus());
    // Anything that ends the edit without a blur (a click on the canvas, a tool, another image)
    // commits through this first.
    setEditorFlush(end);
    return () => setEditorFlush(null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(fitHeight);
  const end = () => {
    if (done.current) return;
    done.current = true;
    onDone(ref.current.value);
  };
  return (
    <textarea
      ref={ref}
      className="text-editor"
      style={{ ...style, position: "absolute" }}
      placeholder={placeholder}
      spellCheck={false}
      onInput={fitHeight}
      onBlur={end}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          end();
        }
      }}
    />
  );
}
