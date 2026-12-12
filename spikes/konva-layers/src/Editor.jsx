// SPIKE, throwaway: the Edit image dialog with react-konva doing the canvas. The layer model is
// React state; the canvas, the layer list, the properties and the JSON are all views of it.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { SceneStage } from "./Layers.jsx";
import { BLENDS, FONT, SCENE, SIZE } from "./scene.js";

const ICON = { text: "T", polaroid: "▣", sticker: "✸", vignette: "◐" };
const TITLE = { text: "Text", polaroid: "Polaroid", sticker: "Sticker", vignette: "Vignette" };
const CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"];
const detail = (l) =>
  l.type === "text" ? l.text : l.type === "polaroid" ? l.caption || "No caption" : l.type === "sticker" ? l.src.split("/").pop() : `${Math.round(l.strength * 100)}% · ${l.blend}`;
const ADD = {
  text: { text: "Double-click to type", width: 1000, fontSize: 110, fill: "#fff7ea", shadow: true },
  sticker: { src: "assets/sticker-font.svg", angle: -8, scale: 0.8 },
  polaroid: { image: "assets/photo.jpg", caption: "", saturation: 0, angle: -5 },
  vignette: { strength: 0.5, blend: "multiply" },
};

function useStageSize(ref) {
  const [px, setPx] = useState(600);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => setPx(Math.min(ref.current.clientWidth, ref.current.clientHeight) - 30));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [ref]);
  return px;
}

export function Editor() {
  const [scene, setScene] = useState(() => structuredClone(SCENE));
  const [selected, setSelected] = useState("polaroid");
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(null); // {id, style, value}
  const box = useRef(null);
  const stageRef = useRef(null);
  const nodes = useRef(0);
  const px = useStageSize(box);
  const full = new URLSearchParams(location.search).has("full");

  useEffect(() => {
    window.__stage = stageRef.current;
    window.editorReady = true;
  });

  const layerOf = (id) => scene.layers.find((l) => l.id === id);
  const patch = (id, change) => setScene((s) => ({ ...s, layers: s.layers.map((l) => (l.id === id ? { ...l, ...change } : l)) }));
  const move = (from, to) =>
    setScene((s) => {
      if (to < 0 || to >= s.layers.length) return s;
      const layers = [...s.layers];
      const [l] = layers.splice(from, 1);
      layers.splice(to, 0, l);
      return { ...s, layers };
    });
  const remove = (id) => {
    setScene((s) => ({ ...s, layers: s.layers.filter((l) => l.id !== id) }));
    setSelected(null);
  };
  const add = (type) => {
    setMenu(false);
    const id = `${type}-${++nodes.current}`;
    setScene((s) => ({ ...s, layers: [...s.layers, { id, type, left: SIZE / 2, top: SIZE / 2, angle: 0, scale: 1, opacity: 1, blend: "source-over", ...ADD[type] }] }));
    setSelected(id);
  };
  const snap = (id, corner) => {
    const node = findNode(id);
    if (!node) return;
    const r = node.getClientRect({ relativeTo: node.getLayer() });
    const m = 70;
    const [v, h] = corner.split("-");
    const dx = h === "left" ? m - r.x : SIZE - m - (r.x + r.width);
    const dy = v === "top" ? m - r.y : SIZE - m - (r.y + r.height);
    patch(id, { left: Math.round(node.x() + dx), top: Math.round(node.y() + dy) });
  };
  const findNode = (id) => stageRef.current?.findOne(`#${id}`);

  // Double-click text: a textarea laid over the text node, as in Konva's own demo.
  const editText = (layer, node) => {
    const stageBox = stageRef.current.container().getBoundingClientRect();
    const hostBox = box.current.getBoundingClientRect();
    const k = px / SIZE;
    const tl = node.getAbsoluteTransform().point({ x: 0, y: 0 });
    setEditing({
      id: layer.id,
      value: layer.text,
      style: {
        left: stageBox.left - hostBox.left + tl.x,
        top: stageBox.top - hostBox.top + tl.y,
        width: node.width() * k * layer.scale,
        height: node.height() * k * layer.scale + 8,
        fontSize: layer.fontSize * k * layer.scale,
        fontFamily: FONT,
        lineHeight: 1.16,
        color: layer.fill,
        transform: `rotate(${layer.angle}deg)`,
      },
    });
    node.hide();
  };
  const stopEditing = () => {
    if (!editing) return;
    patch(editing.id, { text: editing.value });
    findNode(editing.id)?.show();
    setEditing(null);
  };

  const l = layerOf(selected);
  return (
    <div className="dialog">
      <div>
        <h1>Edit image</h1>
        <div className="sub">
          Image 3 · cc1717-folded-with-hat-and-leaf · black — <b>react-konva spike</b>: drag, rotate and resize on the image; double-click text to type on it
        </div>
      </div>
      <div className="cols">
        <div className="pane">
          <div className="row-head">
            <span className="eyebrow">Layers</span>
            <button className="btn" onClick={() => setMenu(!menu)}>+ Add</button>
            {menu && (
              <div className="menu">
                <button onClick={() => add("text")}>Text<small>A line or two, in the shop's hand</small></button>
                <button onClick={() => add("sticker")}>Sticker<small>A badge from the media library</small></button>
                <button onClick={() => add("polaroid")}>Polaroid<small>One photo on a tilted card</small></button>
                <button onClick={() => add("vignette")}>Vignette<small>Darkens the edges</small></button>
              </div>
            )}
          </div>
          {[...scene.layers].reverse().map((layer) => {
            const i = scene.layers.indexOf(layer);
            const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
            return (
              <div key={layer.id} className={`layer${layer.id === selected ? " on" : ""}${layer.hidden ? " hidden" : ""}`} onClick={() => setSelected(layer.id)}>
                <span className="icon">{ICON[layer.type]}</span>
                <span className="name">{TITLE[layer.type]}<small>{detail(layer)}</small></span>
                <span className="tools">
                  <button title="Show or hide" onClick={stop(() => patch(layer.id, { hidden: !layer.hidden }))}>{layer.hidden ? "◌" : "●"}</button>
                  <button title="Move up" disabled={i === scene.layers.length - 1} onClick={stop(() => move(i, i + 1))}>↑</button>
                  <button title="Move down" disabled={i === 0} onClick={stop(() => move(i, i - 1))}>↓</button>
                </span>
              </div>
            );
          })}
          <div className="layer"><span className="icon">🔒</span><span className="name">Mockup<small>always at the bottom</small></span></div>
        </div>
        <div className="stage" ref={box}>
          <div style={full ? { width: px, height: px } : undefined}>
            <div style={full ? { transform: `scale(${px / SIZE})`, transformOrigin: "0 0" } : undefined}>
              <SceneStage
                scene={scene}
                size={full ? SIZE : px}
                stageRef={stageRef}
                editable
                selected={editing ? null : selected}
                onSelect={setSelected}
                onChange={patch}
                onEditText={editText}
              />
            </div>
          </div>
          {editing && (
            <textarea
              className="textedit"
              autoFocus
              style={editing.style}
              value={editing.value}
              onChange={(e) => setEditing({ ...editing, value: e.target.value })}
              onBlur={stopEditing}
              onKeyDown={(e) => (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) && stopEditing()}
            />
          )}
          <div className="hint">Shown at {Math.round((px / SIZE) * 100)}% · renders at 2048 × 2048</div>
        </div>
        <div className="pane">
          {!l ? (
            <span className="eyebrow">Nothing selected</span>
          ) : (
            <Props layer={l} patch={(c) => patch(l.id, c)} remove={() => remove(l.id)} snap={(c) => snap(l.id, c)} />
          )}
        </div>
      </div>
      <div className="foot">
        <details className="grow"><summary>What listing.yaml would store</summary><pre>{JSON.stringify(scene.layers, null, 1)}</pre></details>
        <button className="btn" style={{ border: 0, background: "none", color: "var(--accent)" }}>Cancel</button>
        <button className="btn btn-primary">Save</button>
      </div>
    </div>
  );
}

function Prop({ label, children }) {
  return <div className="prop"><span>{label}</span><div>{children}</div></div>;
}

function Range({ layer, k, patch, min, max, step = 1 }) {
  return <input type="range" min={min} max={max} step={step} value={layer[k]} onChange={(e) => patch({ [k]: Number(e.target.value) })} />;
}

function Props({ layer: l, patch, remove, snap }) {
  return (
    <>
      <div className="row-head">
        <strong>{TITLE[l.type]}</strong>
        <button className="btn" style={{ border: 0, background: "none", color: "var(--accent)" }} onClick={remove}>🗑 Remove</button>
      </div>
      {l.type === "text" && (
        <>
          <Prop label="Text"><input className="input" value={l.text} onChange={(e) => patch({ text: e.target.value })} /></Prop>
          <Prop label="Size"><Range layer={l} k="fontSize" patch={patch} min={40} max={240} /></Prop>
          <Prop label="Colour"><input type="color" value={l.fill} onChange={(e) => patch({ fill: e.target.value })} /></Prop>
        </>
      )}
      {l.type === "polaroid" && (
        <>
          <Prop label="Image">
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <img src={l.image} style={{ width: 36, height: 36, objectFit: "cover", borderRadius: 4 }} />
              <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>photo.jpg</span>
              <button className="btn">Change…</button>
            </div>
          </Prop>
          <Prop label="Caption"><input className="input" value={l.caption} placeholder="No caption" onChange={(e) => patch({ caption: e.target.value })} /></Prop>
          <Prop label="Colour"><Range layer={l} k="saturation" patch={patch} min={-1} max={1} step={0.05} /></Prop>
        </>
      )}
      {l.type === "vignette" && <Prop label="Strength"><Range layer={l} k="strength" patch={patch} min={0} max={1} step={0.05} /></Prop>}
      {l.type !== "vignette" && (
        <>
          <Prop label="Snap to">
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <div className="pad">
                {CORNERS.map((c) => (
                  <button key={c} title={c.replace("-", " ")} onClick={() => snap(c)}
                    style={{ alignItems: c.startsWith("top") ? "start" : "end", justifyContent: c.endsWith("left") ? "start" : "end" }}>
                    <span />
                  </button>
                ))}
              </div>
              <span style={{ fontSize: 12, color: "var(--soft)" }}>or drag it on the image</span>
            </div>
          </Prop>
          <Prop label="Angle"><Range layer={l} k="angle" patch={patch} min={-30} max={30} step={0.5} /></Prop>
        </>
      )}
      <Prop label="Opacity"><Range layer={l} k="opacity" patch={patch} min={0} max={1} step={0.05} /></Prop>
      <Prop label="Blend">
        <select value={l.blend} onChange={(e) => patch({ blend: e.target.value })}>{BLENDS.map((b) => <option key={b}>{b}</option>)}</select>
      </Prop>
    </>
  );
}

