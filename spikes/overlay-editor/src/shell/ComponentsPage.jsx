// SPIKE, throwaway. The Graphic components library, styled like pages/ListingTemplatesPage.tsx.
import { useState } from "react";
import * as A from "../app/actions.js";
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
  const [deleting, setDeleting] = useState(null);
  return (
    <>
      <PageHead
        title="Graphic components"
        meta={plural(presets.length, "component")}
        actions={
          <button type="button" className="rs-btn rs-btn-primary" onClick={() => open(A.createComponent())}>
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

/** A small centred dialog, like components/ui/Dialog.tsx (ConfirmDialog). */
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
