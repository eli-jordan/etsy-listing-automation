// SPIKE, throwaway. The Graphic components library, styled like pages/ListingTemplatesPage.tsx.
import { useState } from "react";
import * as A from "../app/actions.js";
import { SIZE } from "../core/model.js";
import { ctxOf, get, useStore } from "../app/store.js";
import { presetScene, useThumb } from "../app/thumbs.js";
import { plural, usesOf } from "./data.js";
import { Ico } from "./icons.jsx";
import { PageHead } from "./ListingPage.jsx";
import { go } from "./router.js";

const open = (id) => go(`/components/${encodeURIComponent(id)}`);

export function ComponentsPage() {
  const presets = useStore((s) => s.doc.presets);
  useStore((s) => s.doc.images);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(null);
  return (
    <>
      <PageHead
        title="Graphic components"
        meta={plural(presets.length, "component")}
        actions={
          <button type="button" className="rs-btn rs-btn-primary" onClick={() => setCreating(true)}>
            <Ico name="plus" size={15} strokeWidth={2.4} /> New component
          </button>
        }
      />
      <div className="rs-card-grid">
        {presets.map((p) => (
          <ComponentCard key={p.id} preset={p} onDelete={() => setDeleting(p)} />
        ))}
      </div>
      <p className="rs-note">
        <Ico name="info" size={16} /> Add a component to an image from the image editor&rsquo;s toolbar (L). Each copy stays linked: change the component here and every image follows.
      </p>
      {creating && <NewComponentDialog onClose={() => setCreating(false)} />}
      {deleting && <DeleteComponentDialog preset={deleting} onClose={() => setDeleting(null)} />}
    </>
  );
}

function ComponentCard({ preset, onDelete }) {
  const s = get();
  const ctx = ctxOf(s, localStorage.getItem("overlay-shell:preview-on") ?? s.ui.imageKey) ?? ctxOf(s, s.listings[0].images[0].key);
  const thumb = useThumb(preset.elements.length ? presetScene(preset, ctx) : null, 320);
  const uses = usesOf(s, preset.id);
  const vars = preset.variables.length;
  return (
    <article className="rs-card">
      <button type="button" className="rs-card__gallery" onClick={() => open(preset.id)} aria-label={`Open ${preset.name}`}>
        {thumb ? <img src={thumb} alt="" /> : preset.elements.length ? <span className="rs-shimmer" /> : <span className="rs-faint">Empty</span>}
      </button>
      <div className="rs-card__body">
        <span className="rs-card__name">{preset.name}</span>
        <span className="rs-card__meta">
          {plural(vars, "variable")} · {uses ? `Used on ${plural(uses, "image")}` : "Not used yet"}
        </span>
      </div>
      <div className="rs-card__foot">
        <button type="button" className="rs-btn rs-btn-secondary" onClick={() => open(preset.id)}>
          Edit
        </button>
        <span className="rs-topbar__fill" />
        <button type="button" className="rs-btn-icon" aria-label={`Delete ${preset.name}`} title="Delete" onClick={onDelete}>
          <Ico name="trash" size={17} />
        </button>
      </div>
    </article>
  );
}

/** A small centred dialog, like components/ui/Dialog.tsx. */
function SmallDialog({ title, onClose, children, actions, onSubmit }) {
  return (
    <div className="rs-modal" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="rs-modal__backdrop" onClick={onClose} />
      <form
        className="rs-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <div className="rs-dialog__head">
          <h2>{title}</h2>
          <button type="button" className="rs-btn-icon" aria-label="Close" onClick={onClose}>
            <Ico name="x" size={18} />
          </button>
        </div>
        {children}
        <div className="rs-dialog__actions">
          <button type="button" className="rs-btn rs-btn-ghost" onClick={onClose}>
            Cancel
          </button>
          {actions}
        </div>
      </form>
    </div>
  );
}

const SIZES = [
  { id: "square", label: "Square", width: 1000, height: 1000 },
  { id: "landscape", label: "Landscape", width: 1200, height: 800 },
  { id: "portrait", label: "Portrait", width: 800, height: 1200 },
  { id: "banner", label: "Banner", width: 1600, height: 400 },
  { id: "custom", label: "Custom" },
];

const clampPx = (v) => Math.max(50, Math.min(SIZE, Math.round(Number(v) || 0)));

function NewComponentDialog({ onClose }) {
  const [name, setName] = useState(() => A.freeComponentName());
  const [pick, setPick] = useState("square");
  const [custom, setCustom] = useState({ width: "800", height: "600" });
  const chosen = SIZES.find((s) => s.id === pick);
  const width = pick === "custom" ? clampPx(custom.width) : chosen.width;
  const height = pick === "custom" ? clampPx(custom.height) : chosen.height;
  const create = () => {
    const id = A.createComponent({ name: name.trim() || A.freeComponentName(), width, height });
    onClose();
    open(id);
  };
  return (
    <SmallDialog
      title="New component"
      onClose={onClose}
      onSubmit={create}
      actions={
        <button type="submit" className="rs-btn rs-btn-primary">
          Create
        </button>
      }
    >
      <label className="rs-field">
        <span className="rs-field__label">Name</span>
        <input className="rs-input" value={name} autoFocus onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="rs-field" role="radiogroup" aria-label="Size">
        <span className="rs-field__label">Size</span>
        <div className="rs-sizes">
          {SIZES.map((s) => {
            const w = s.width ?? width;
            const h = s.height ?? height;
            const k = 44 / Math.max(w, h);
            return (
              <button key={s.id} type="button" role="radio" aria-checked={pick === s.id} className="rs-size" onClick={() => setPick(s.id)}>
                <span className="rs-size__box">
                  <span className={s.id === "custom" ? "rs-size__shape rs-size__shape--dashed" : "rs-size__shape"} style={{ width: w * k, height: h * k }} />
                </span>
                <b>{s.label}</b>
                <span>{s.id === "custom" ? "Your own" : `${s.width} × ${s.height}`}</span>
              </button>
            );
          })}
        </div>
        {pick === "custom" && (
          <div className="rs-size-custom">
            <label>
              <span>Width</span>
              <input className="rs-input" type="number" min={50} max={SIZE} value={custom.width} onChange={(e) => setCustom({ ...custom, width: e.target.value })} onBlur={() => setCustom({ ...custom, width: String(clampPx(custom.width)) })} />
            </label>
            <span className="rs-faint">×</span>
            <label>
              <span>Height</span>
              <input className="rs-input" type="number" min={50} max={SIZE} value={custom.height} onChange={(e) => setCustom({ ...custom, height: e.target.value })} onBlur={() => setCustom({ ...custom, height: String(clampPx(custom.height)) })} />
            </label>
            <span className="rs-faint">px</span>
          </div>
        )}
        <span className="rs-field__hint">
          In listing-image pixels: an image is {SIZE} × {SIZE}. The component scales when you place it, so this sets its shape and how sharp it stays.
        </span>
      </div>
    </SmallDialog>
  );
}

function DeleteComponentDialog({ preset, onClose }) {
  const uses = usesOf(get(), preset.id);
  return (
    <SmallDialog
      title={`Delete ${preset.name}?`}
      onClose={onClose}
      onSubmit={() => {
        A.deleteComponent(preset.id);
        onClose();
      }}
      actions={
        <button type="submit" className="rs-btn rs-btn-danger" autoFocus>
          Delete
        </button>
      }
    >
      <p className="rs-dialog__text">
        {uses
          ? `It's used on ${plural(uses, "image")}. Those copies become plain elements, so the images look the same but no longer follow the component.`
          : "It isn't used on any image yet."}
      </p>
    </SmallDialog>
  );
}
