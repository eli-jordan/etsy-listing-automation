// SPIKE, throwaway. The overlay editor inside the app frame: an image of a listing (a wide dialog over
// the Images tab that can fill the screen), or one graphic component (a page).
// The editor itself (src/app/App.jsx) is unchanged in what it draws; this adds the top bar and
// keeps the store's open image or component in step with the address.
import { useEffect, useRef, useState } from "react";
import * as A from "../app/actions.js";
import App from "../app/App.jsx";
import { MockupBar } from "../app/Panel.jsx";
import { get, setUi, subscribe, useSaveState, useStore } from "../app/store.js";
import { imageTitle } from "./data.js";
import { Ico } from "./icons.jsx";
import { back, go, imagePath, listingPath, replace } from "./router.js";

const LAST_PREVIEW = "overlay-shell:preview-on";
const FULL = "overlay-shell:editor-full";

/** Open what the route names in the editor's store. Leaving a component saves its draft first. */
export function syncEditor(route) {
  const s = get();
  const leaveComponent = () => {
    if (s.ui.mode !== "preset") return;
    A.syncDraft();
    A.closePreset(false);
  };
  if (route.page === "listing" && route.edit) {
    leaveComponent();
    const key = `${route.name}/${route.edit}`;
    const ui = get().ui;
    if (ui.imageKey !== key || ui.mode !== "image") setUi({ mode: "image", listing: route.name, imageKey: key, selection: [], tool: "select", editing: null });
    return;
  }
  if (route.page === "component") {
    if (s.ui.mode === "preset" && s.doc.draft?.id === route.id) return;
    leaveComponent();
    if (!get().doc.presets.some((p) => p.id === route.id)) return;
    const known = (k) => k && get().listings.some((l) => l.images.some((i) => i.key === k));
    const preview = [route.query.from, localStorage.getItem(LAST_PREVIEW), get().ui.imageKey].find(known) ?? null;
    A.openPreset(route.id, preview);
    return;
  }
  leaveComponent();
}

// "Edit component" on a selected instance: the component's page, remembering the image.
A.shellHooks.editComponent = (id) => go(`/components/${encodeURIComponent(id)}?from=${encodeURIComponent(get().ui.imageKey)}`);

function SaveIndicator({ pending = false }) {
  const save = useSaveState();
  const saving = pending || save.kind === "saving";
  return (
    <span className={`rs-save ${saving ? "rs-save--saving" : ""}`} role="status" aria-live="polite">
      {saving ? <span className="rs-spinner" /> : <Ico name="check" size={14} />}
      {saving ? "Saving…" : "Saved"}
    </span>
  );
}

/** The listing and image the editor has open; the strip changes the image, the address follows. */
function useOpenImage(routeKey) {
  const imageKey = useStore((s) => s.ui.imageKey);
  const listings = useStore((s) => s.listings);
  const mode = useStore((s) => s.ui.mode);
  // Only once the store has opened the route's image: before that its imageKey is stale.
  const synced = useRef(false);
  const seenRoute = useRef(routeKey);
  if (seenRoute.current !== routeKey) {
    seenRoute.current = routeKey;
    synced.current = false;
  }
  if (mode === "image" && imageKey === routeKey) synced.current = true;
  useEffect(() => {
    if (!synced.current || mode !== "image" || !imageKey || imageKey === routeKey) return;
    const listing = listings.find((l) => l.images.some((i) => i.key === imageKey));
    const image = listing?.images.find((i) => i.key === imageKey);
    if (image) replace(imagePath(listing.name, image.entryId));
  }, [imageKey, routeKey, mode, listings]);
  for (const listing of listings) {
    const image = listing.images.find((i) => i.key === routeKey);
    if (image) return { listing, image };
  }
  return null;
}

/** Whether editor dialogs fill the window; one choice shared by the image and component editors. */
function useFullScreen() {
  const [full, setFull] = useState(() => localStorage.getItem(FULL) === "1");
  const toggle = () =>
    setFull((f) => {
      localStorage.setItem(FULL, f ? "0" : "1");
      return !f;
    });
  return [full, toggle];
}

/** A wide dialog holding an editor: title on the left, then `actions`, full screen and close. */
function EditorDialog({ label, title, saving, actions, onClose, children }) {
  const [full, toggleFull] = useFullScreen();
  return (
    <div className={`rs-modal ${full ? "rs-modal--full" : ""}`}>
      <div className="rs-modal__backdrop" onClick={onClose} />
      <div className={`rs-wide ${full ? "rs-wide--full" : ""}`} role="dialog" aria-modal="true" aria-label={label}>
        <div className="rs-topbar">
          <div className="rs-topbar__title">{title}</div>
          {saving !== undefined && <SaveIndicator pending={saving} />}
          <span className="rs-topbar__fill" />
          {actions}
          <button
            type="button"
            className="rs-btn-icon"
            aria-label={full ? "Exit full screen" : "Full screen"}
            aria-pressed={full}
            title={full ? "Exit full screen" : "Full screen"}
            onClick={toggleFull}
          >
            <Ico name={full ? "shrink" : "expand"} size={18} />
          </button>
          <button type="button" className="rs-btn-icon" aria-label="Close" title="Close" onClick={onClose}>
            <Ico name="x" size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** The image editor: a wide dialog over the Images tab, which can grow to fill the whole screen. */
export function ImageEditor({ route }) {
  const key = `${route.name}/${route.edit}`;
  const open = useOpenImage(key);
  const ready = useStore((s) => s.ui.mode === "image" && s.ui.imageKey === key);
  const close = () => back(listingPath(route.name, "images"));
  if (!open) return null;
  return (
    <EditorDialog
      label={`Edit ${imageTitle(open.image)}`}
      saving={false}
      actions={ready && <MockupBar />}
      onClose={close}
      title={
        <>
          <h2>{open.listing.label}</h2>
          <span className="rs-topbar__sub">
            <span className="rs-faint">{open.listing.name} ·</span> {imageTitle(open.image)}
          </span>
        </>
      }
    >
      <div className="editor-host">{ready && <App />}</div>
    </EditorDialog>
  );
}

/** One graphic component, in the same dialog over the Graphic components page. Edits save as they
 * are made (the draft syncs to it). Close goes back where it was opened from: the library or an image. */
export function ComponentEditor({ route }) {
  const draft = useStore((s) => (s.ui.mode === "preset" ? s.doc.draft : null));
  const preset = useStore((s) => s.doc.presets.find((p) => p.id === route.id));
  const [pending, setPending] = useState(false);
  useAutosaveDraft(setPending);
  const ready = draft?.id === route.id;
  const close = () => back("/components");
  if (!preset)
    return (
      <EditorDialog label="No such component" onClose={close} title={<h2>No such component</h2>}>
        <div className="rs-stub">This component doesn&apos;t exist any more.</div>
      </EditorDialog>
    );
  return (
    <EditorDialog
      label={`Edit component ${(draft ?? preset).name}`}
      saving={pending}
      onClose={close}
      actions={ready && <PreviewOn />}
      title={
        <>
          <span className="rs-topbar__crumb">Graphic components /</span>
          <h2>{(draft ?? preset).name}</h2>
        </>
      }
    >
      <div className="editor-host">{ready && <App />}</div>
    </EditorDialog>
  );
}

/** Copies the draft into the component half a second after the last change. */
function useAutosaveDraft(setPending) {
  const timer = useRef(null);
  useEffect(() => {
    let last = get().doc.draft;
    const unsub = subscribe(() => {
      const d = get().doc.draft;
      if (d === last) return;
      last = d;
      if (!A.draftChanged()) return;
      setPending(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        A.syncDraft();
        setPending(false);
      }, 500);
    });
    return () => {
      unsub();
      clearTimeout(timer.current);
      A.syncDraft();
    };
  }, [setPending]);
}

/** "Preview on: <listing> · <image> ▾": whose data fills {listing.*} in the defaults. */
function PreviewOn() {
  const previewKey = useStore((s) => s.ui.previewKey ?? s.ui.imageKey);
  const listings = useStore((s) => s.listings);
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = (e) => !wrap.current?.contains(e.target) && setOpen(false);
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);
  const listing = listings.find((l) => l.images.some((i) => i.key === previewKey));
  const image = listing?.images.find((i) => i.key === previewKey);
  return (
    <div className="rs-preview-on" ref={wrap}>
      <button type="button" className="rs-btn rs-btn-secondary rs-btn-sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="rs-faint">Preview on:</span>
        <b>{listing ? `${listing.label} · ${imageTitle(image)}` : "Choose an image"}</b>
        <Ico name="caret" size={13} />
      </button>
      {open && (
        <div className="rs-menu" role="menu">
          {listings.map((l) => (
            <div key={l.name} className="rs-menu__group">
              <div className="rs-menu__title">
                {l.label} <span className="rs-faint">· {l.name}</span>
              </div>
              {l.images.map((img) => (
                <button
                  key={img.key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={img.key === previewKey}
                  className="rs-menu__item"
                  onClick={() => {
                    setUi({ previewKey: img.key });
                    localStorage.setItem(LAST_PREVIEW, img.key);
                    setOpen(false);
                  }}
                >
                  <img src={img.src} alt="" />
                  <span>{imageTitle(img)}</span>
                  {img.key === previewKey && <Ico name="check" size={14} />}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
