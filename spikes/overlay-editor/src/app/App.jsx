// SPIKE, throwaway. The editor: canvas, dock, quick actions, filmstrip, the panel. The app frame
// (src/shell) supplies the top bar, the routes and the component library around it.
import { useEffect, useState } from "react";
import * as A from "./actions.js";
import Canvas, { canvasApi } from "./Canvas.jsx";
import { IconButton } from "./controls.jsx";
import { Icon } from "./icons.jsx";
import Panel from "./Panel.jsx";
import { SHAPES } from "../core/model.js";
import { issuesFor } from "../core/resolve.js";
import { ctxOf, get, listingOf, nodesOf, redo, setUi, undo, useStore } from "./store.js";

const TOOLS = [
  { id: "select", icon: "select", label: "Select", key: "V" },
  "sep",
  { id: "text", icon: "text", label: "Text", key: "T" },
  { id: "image", icon: "image", label: "Image", key: "I" },
  { id: "sticker", icon: "sticker", label: "Sticker", key: "S" },
  { id: "shape", icon: "shape", label: "Shape", key: "R" },
  { id: "preset", icon: "preset", label: "Add component", key: "L", imageOnly: true },
];

export default function App() {
  useShortcuts();
  const mode = useStore((s) => s.ui.mode);
  return (
    <div className={`app mode-${mode}`}>
      <Canvas />
      <LeftColumn />
      <Panel />
      <QuickActions />
      <Dock />
      <Zoom />
      <Toast />
    </div>
  );
}

// Arm a tool from the dock or its key. Shape opens its flyout of kinds above the dock.
function pickTool(t, fromKey = false) {
  const s = get();
  if (t.id === "shape") {
    const open = fromKey || !(s.ui.tool === "shape" && s.ui.shapeMenu);
    return setUi({ tool: "shape", shapeMenu: open, selection: [], editing: null });
  }
  setUi({ tool: t.id, shapeMenu: false, selection: t.id === "select" ? s.ui.selection : [], editing: null });
}

function ShapeFlyout() {
  const kind = useStore((s) => s.ui.shapeKind ?? "rect");
  return (
    <div className="flyout" role="menu" aria-label="Shapes">
      {SHAPES.map((o) => (
        <button
          key={o.value}
          type="button"
          role="menuitemradio"
          aria-checked={kind === o.value}
          className={`tool ${kind === o.value ? "on" : ""}`}
          onClick={() => setUi({ shapeKind: o.value, shapeMenu: false })}
          aria-label={o.label}
          data-tip={o.label}
        >
          <Icon name={o.value} size={20} />
        </button>
      ))}
    </div>
  );
}

function Dock() {
  const tool = useStore((s) => s.ui.tool);
  const mode = useStore((s) => s.ui.mode);
  const shapeMenu = useStore((s) => s.ui.tool === "shape" && s.ui.shapeMenu);
  const shapeKind = useStore((s) => s.ui.shapeKind ?? "rect");
  return (
    <nav className="dock" aria-label="Tools">
      {TOOLS.map((t, i) =>
        t === "sep" ? (
          <span key={i} className="dock-sep" />
        ) : (
          <span key={t.id} className="tool-slot">
            {t.id === "shape" && shapeMenu && <ShapeFlyout />}
            <button
              type="button"
              className={`tool ${tool === t.id ? "on" : ""}`}
              disabled={t.imageOnly && mode === "preset"}
              onClick={() => {
                // Text from the dock drops a "Your text" in the middle, ready to type. The T key arms
                // the tool instead, to click where the text goes.
                if (t.id === "text") return canvasApi.addText();
                pickTool(t);
              }}
              aria-label={t.label}
              aria-expanded={t.id === "shape" ? shapeMenu : undefined}
              data-tip={shapeMenu && t.id === "shape" ? undefined : `${t.label}  ${t.key}`}
            >
              <Icon name={t.id === "shape" && tool === "shape" ? shapeKind : t.icon} size={20} />
            </button>
          </span>
        ),
      )}
    </nav>
  );
}

function QuickActions() {
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const hasSel = useStore((s) => s.ui.selection.length > 0);
  // The shape flyout sits where this bar is.
  const shapeMenu = useStore((s) => s.ui.tool === "shape" && s.ui.shapeMenu);
  if (shapeMenu) return null;
  return (
    <div className="quick">
      <IconButton icon="undo" label="Undo" kbd="Ctrl Z" onClick={undo} disabled={!canUndo} size={17} />
      <IconButton icon="redo" label="Redo" kbd="Ctrl Shift Z" onClick={redo} disabled={!canRedo} size={17} />
      <IconButton icon="duplicate" label="Duplicate" kbd="Ctrl D" onClick={A.duplicate} disabled={!hasSel} size={17} />
      <IconButton icon="trash" label="Delete" kbd="Del" onClick={A.removeSelection} disabled={!hasSel} size={17} />
    </div>
  );
}

function Zoom() {
  const [, force] = useState(0);
  const v = canvasApi.getView?.();
  useEffect(() => {
    const t = setInterval(() => force((x) => x + 1), 300);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="zoom">
      <IconButton icon="minus" label="Zoom out" size={15} onClick={() => canvasApi.zoomBy(1 / 1.25)} />
      <button type="button" className="zoom-value" onClick={() => canvasApi.fit()} data-tip="Fit to screen">
        {v ? `${Math.round(v.scale * 100)}%` : ""}
      </button>
      <IconButton icon="plus" label="Zoom in" size={15} onClick={() => canvasApi.zoomBy(1.25)} />
    </div>
  );
}

// The app frame dropped the Listings | Presets switch and the listing selector: the editor opens
// on one listing's image (or one component), and the strip moves between this listing's images.
function LeftColumn() {
  const mode = useStore((s) => s.ui.mode);
  return <div className="left left-listings">{mode === "image" ? <Filmstrip /> : null}</div>;
}

function Filmstrip() {
  const listingName = useStore((s) => s.ui.listing);
  const imageKey = useStore((s) => s.ui.imageKey);
  const images = useStore((s) => s.doc.images);
  const presets = useStore((s) => s.doc.presets);
  useStore((s) => s.doc.fields);
  useStore((s) => s.listings);
  const listing = listingOf(get(), listingName);
  return (
    <>
      <div className="filmstrip">
        {listing.images.map((img, i) => {
          const count = images[img.key]?.elements?.length ?? 0;
          const issues = count ? issuesFor(images[img.key].elements, presets, ctxOf(get(), img.key)) : [];
          const error = issues.some((x) => x.level === "error");
          const tip = issues.length ? issues.map((x) => x.message).join("\n") : `${i + 1}. ${img.colourName}`;
          return (
            <button key={img.key} type="button" className={`frame ${img.key === imageKey ? "on" : ""}`} onClick={() => A.goToImage(img.key)} data-tip={tip} aria-label={`Image ${i + 1}${issues.length ? `, ${issues.length} warning${issues.length === 1 ? "" : "s"}` : ""}`}>
              <img src={img.src} alt="" />
              <span className="frame-num">{i + 1}</span>
              {count > 0 && !issues.length && <span className="frame-count">{count}</span>}
              {issues.length > 0 && (
                <span className={`frame-warn ${error ? "error" : ""}`}>
                  <Icon name={error ? "error" : "warning"} size={12} stroke={2.2} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}

function Toast() {
  const toast = useStore((s) => s.ui.toast);
  if (!toast) return null;
  return (
    <div className="toast" role="status">
      <span>{toast.text}</span>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action.run();
            setUi({ toast: null });
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  );
}

function useShortcuts() {
  useEffect(() => {
    const keys = Object.fromEntries(TOOLS.filter((t) => t !== "sep").map((t) => [t.key.toLowerCase(), t]));
    const onKey = (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const s = get();
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z") {
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if (mod && k === "y") return (e.preventDefault(), redo());
      if (mod && k === "c") return A.copySelection();
      if (mod && k === "v") return (e.preventDefault(), A.paste());
      if (mod && k === "d") return (e.preventDefault(), A.duplicate());
      if (mod && k === "g") return (e.preventDefault(), e.shiftKey ? A.ungroupSelection() : A.groupSelection());
      if (mod && k === "a") {
        e.preventDefault();
        return A.select(nodesOf(s).map((n) => n.id));
      }
      if (mod) return;
      if (k === "delete" || k === "backspace") return A.removeSelection();
      if (k === "escape") {
        if (s.ui.shapeMenu) return setUi({ shapeMenu: false });
        return s.ui.selection.length ? A.select([]) : setUi({ tool: "select" });
      }
      if (k === "]") return A.reorder(e.shiftKey ? "front" : "forward");
      if (k === "[") return A.reorder(e.shiftKey ? "back" : "backward");
      if (k === "enter" && s.ui.selection.length === 1) {
        const n = nodesOf(s).find((x) => x.id === s.ui.selection[0]);
        if (n?.type === "text") return setUi({ editing: { id: n.id } });
      }
      if (k.startsWith("arrow") && s.ui.selection.length) {
        e.preventDefault();
        const d = e.shiftKey ? 20 : 2;
        const dx = k === "arrowleft" ? -d : k === "arrowright" ? d : 0;
        const dy = k === "arrowup" ? -d : k === "arrowdown" ? d : 0;
        return A.update(s.ui.selection, (n) => ({ x: n.x + dx, y: n.y + dy }), "nudge");
      }
      const t = keys[k];
      if (t && !(t.imageOnly && s.ui.mode === "preset")) pickTool(t, true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

