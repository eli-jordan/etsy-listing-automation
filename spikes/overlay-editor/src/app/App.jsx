// SPIKE, throwaway. The editor shell: canvas, dock, quick actions, filmstrip, the panel.
import { useEffect, useRef, useState } from "react";
import * as A from "./actions.js";
import Canvas, { canvasApi } from "./Canvas.jsx";
import { IconButton, Menu, MenuItem } from "./controls.jsx";
import { Icon } from "./icons.jsx";
import Panel from "./Panel.jsx";
import { issuesFor } from "../core/resolve.js";
import { ctxOf, get, listingOf, nodesOf, redo, setUi, undo, usagesOf, useStore } from "./store.js";
import { presetScene, useThumb } from "./thumbs.js";

const TOOLS = [
  { id: "select", icon: "select", label: "Select", key: "V" },
  { id: "hand", icon: "hand", label: "Hand", key: "H" },
  "sep",
  { id: "text", icon: "text", label: "Text", key: "T" },
  { id: "image", icon: "image", label: "Image", key: "I" },
  { id: "sticker", icon: "sticker", label: "Sticker", key: "S" },
  { id: "shape", icon: "shape", label: "Shape", key: "R" },
  { id: "polaroid", icon: "polaroid", label: "Polaroid", key: "P", imageOnly: true },
  { id: "preset", icon: "preset", label: "Presets", key: "L", imageOnly: true },
];

export default function App() {
  useShortcuts();
  const mode = useStore((s) => s.ui.mode);
  return (
    <div className={`app mode-${mode}`}>
      <Canvas />
      <LeftColumn />
      {mode === "preset" && <PresetBar />}
      <Panel />
      <QuickActions />
      <Dock />
      <Zoom />
      <Toast />
    </div>
  );
}

function Dock() {
  const tool = useStore((s) => s.ui.tool);
  const mode = useStore((s) => s.ui.mode);
  return (
    <nav className="dock" aria-label="Tools">
      {TOOLS.map((t, i) =>
        t === "sep" ? (
          <span key={i} className="dock-sep" />
        ) : (
          <button
            key={t.id}
            type="button"
            className={`tool ${tool === t.id ? "on" : ""}`}
            disabled={t.imageOnly && mode === "preset"}
            onClick={() => {
              // Text from the dock drops a "Your text" in the middle, ready to type. The T key arms
              // the tool instead, to click where the text goes.
              if (t.id === "text") return canvasApi.addText();
              setUi({ tool: t.id, selection: t.id === "select" || t.id === "hand" ? get().ui.selection : [], editing: null });
            }}
            aria-label={t.label}
            data-tip={`${t.label}  ${t.key}`}
          >
            <Icon name={t.icon} size={20} />
          </button>
        ),
      )}
    </nav>
  );
}

function QuickActions() {
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const hasSel = useStore((s) => s.ui.selection.length > 0);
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

function LeftColumn() {
  const view = useStore((s) => s.ui.view);
  const mode = useStore((s) => s.ui.mode);
  return (
    <div className={`left left-${view}`}>
      <div className="view-switch" role="tablist" aria-label="Browse">
        {[
          ["listings", "Listings"],
          ["presets", "Presets"],
        ].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? "on" : ""} onClick={() => A.showView(id)}>
            {label}
          </button>
        ))}
      </div>
      {view === "presets" ? <PresetList /> : mode === "image" ? <Filmstrip /> : null}
    </div>
  );
}

function PresetList() {
  const presets = useStore((s) => s.doc.presets);
  const openId = useStore((s) => (s.ui.mode === "preset" ? s.doc.draft?.id : null));
  return (
    <div className="preset-list">
      <div className="preset-list-head">
        <b>Presets</b>
        <button type="button" className="btn btn-primary btn-small" onClick={A.newPreset}>
          <Icon name="plus" size={14} /> New preset
        </button>
      </div>
      <ul>
        {presets.map((p) => (
          <PresetRow key={p.id} preset={p} on={p.id === openId} />
        ))}
      </ul>
    </div>
  );
}

function PresetRow({ preset, on }) {
  const doc = useStore((s) => s.doc);
  const thumb = useThumb(presetScene(preset, ctxOf(get())), 112);
  const uses = usagesOf(doc, preset.id).length;
  const vars = preset.variables.length;
  return (
    <li>
      <button type="button" className={`preset-row ${on ? "on" : ""}`} onClick={() => A.switchPreset(preset.id)}>
        <span className="preset-row-thumb">{thumb ? <img src={thumb} alt="" /> : preset.elements.length ? <span className="shimmer" /> : <Icon name="preset" size={18} />}</span>
        <span className="preset-row-text">
          <b>{preset.name}</b>
          <span>
            {vars} variable{vars === 1 ? "" : "s"} · {uses ? `on ${uses} image${uses === 1 ? "" : "s"}` : "not used yet"}
          </span>
        </span>
      </button>
    </li>
  );
}

function Filmstrip() {
  const listingName = useStore((s) => s.ui.listing);
  const imageKey = useStore((s) => s.ui.imageKey);
  const images = useStore((s) => s.doc.images);
  const presets = useStore((s) => s.doc.presets);
  useStore((s) => s.doc.fields);
  const listings = useStore((s) => s.listings);
  const listing = listingOf(get(), listingName);
  const [open, setOpen] = useState(false);
  const btn = useRef(null);
  return (
    <>
      <div className="listing-switch">
        <button ref={btn} type="button" className="listing-btn" onClick={() => setOpen((o) => !o)}>
          <span className="listing-btn-text">
            <b>{listing.label}</b>
            <span>{listing.kind === "custom" ? "Custom listing" : "Listing"} · {listing.images.length} images</span>
          </span>
          <Icon name="chevronDown" size={16} />
        </button>
        {open && (
          <Menu anchor={btn.current} onClose={() => setOpen(false)} align="left">
            <div className="menu-title">Listings</div>
            {listings.map((l) => (
              <MenuItem
                key={l.name}
                icon={l.name === listingName ? "check" : undefined}
                hint={l.kind === "custom" ? "Custom" : null}
                onClick={() => {
                  setUi({ listing: l.name, imageKey: l.images[0].key, selection: [], editing: null });
                  setOpen(false);
                }}
              >
                {l.label}
              </MenuItem>
            ))}
          </Menu>
        )}
      </div>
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

function PresetBar() {
  const draft = useStore((s) => s.doc.draft);
  const doc = useStore((s) => s.doc);
  const original = doc.presets.find((p) => p.id === draft?.id);
  const changed = JSON.stringify(original) !== JSON.stringify(draft);
  const uses = draft ? usagesOf(doc, draft.id).length : 0;
  const inView = useStore((s) => s.ui.view === "presets");
  if (!draft) return null;
  return (
    <div className={`preset-bar ${inView ? "preset-bar-view" : ""}`}>
      <span className="preset-bar-icon">
        <Icon name="preset" size={18} />
      </span>
      <span className="preset-bar-text">
        <b>Editing preset · {draft.name}</b>
        <span>{uses ? `Saving updates ${uses} linked image${uses === 1 ? "" : "s"}` : "Not used on any image yet"}</span>
      </span>
      {inView ? (
        changed && (
          <button type="button" className="btn btn-ghost" onClick={() => A.finishPreset(false)}>
            Discard changes
          </button>
        )
      ) : (
        <button type="button" className="btn btn-ghost" onClick={() => A.closePreset(false)}>
          {changed ? "Discard" : "Close"}
        </button>
      )}
      <button type="button" className="btn btn-primary" onClick={() => A.finishPreset(true)} disabled={!changed}>
        Save preset
      </button>
    </div>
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
      if (mod && k === "a") {
        e.preventDefault();
        return A.select(nodesOf(s).map((n) => n.id));
      }
      if (mod) return;
      if (k === "delete" || k === "backspace") return A.removeSelection();
      if (k === "escape") return s.ui.selection.length ? A.select([]) : setUi({ tool: "select" });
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
      if (t && !(t.imageOnly && s.ui.mode === "preset")) setUi({ tool: t.id, editing: null, selection: t.id === "select" || t.id === "hand" ? s.ui.selection : [] });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

