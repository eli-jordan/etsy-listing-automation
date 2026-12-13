// SPIKE, throwaway. One store: the document (presets, images, the preset being edited) with an undo
// history, plus UI state that isn't undone.
import { useSyncExternalStore } from "react";
import { migrateDoc, seedDoc } from "../core/migrate.js";

const STORAGE = "overlay-spike-v4";
const OLD_STORAGE = "overlay-spike-v3";
const listeners = new Set();
let state = null;

export const get = () => state;
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = () => listeners.forEach((l) => l());

export function useStore(selector) {
  return useSyncExternalStore(subscribe, () => selector(state));
}

const readJson = (k) => {
  try {
    return JSON.parse(localStorage.getItem(k));
  } catch {
    return null;
  }
};

/** `saved` is cache/project.json. The newest copy wins: this browser's, then the old-model copy
 *  (converted), then the project file, then the seeds. */
export function init(listings, saved = null) {
  listings = withPicks(listings, readJson(`${STORAGE}:picks`) ?? {});
  const found = readJson(STORAGE) ?? readJson(OLD_STORAGE) ?? (saved?.presets ? saved : null);
  const doc = found ? migrateDoc(found, listings) : seedDoc();
  doc.fields ??= {};
  doc.draft = null;
  const at = localStorage.getItem(`${STORAGE}:at`) ?? localStorage.getItem(`${OLD_STORAGE}:at`) ?? "";
  const first = listings.find((l) => l.images.some((i) => i.key === at)) ?? listings[0];
  const imageKey = first.images.some((i) => i.key === at) ? at : first.images[0].key;
  state = {
    listings,
    doc,
    past: [],
    future: [],
    merge: null,
    ui: { listing: first.name, imageKey, selection: [], tool: "select", editing: null, mode: "image", view: "listings", previewKey: null, toast: null },
  };
  persist();
}

// The open in-place text editor registers how to commit what was typed. Any UI change that ends or
// replaces the edit commits it first: the textarea unmounts before its blur would fire.
let editorFlush = null;
export function setEditorFlush(fn) {
  editorFlush = fn;
}
function flushEditor() {
  const f = editorFlush;
  editorFlush = null;
  f?.();
}

/** UI changes: not in the undo history. */
export function setUi(patch) {
  if (editorFlush && state.ui.editing) {
    const peek = typeof patch === "function" ? patch(state.ui) : patch;
    const ends = "editing" in peek && (peek.editing?.id !== state.ui.editing.id || peek.editing?.child !== state.ui.editing.child);
    if (ends || "imageKey" in peek || "mode" in peek) flushEditor();
  }
  const next = typeof patch === "function" ? patch(state.ui) : patch;
  state = { ...state, ui: { ...state.ui, ...next } };
  if (next.imageKey) localStorage.setItem(`${STORAGE}:at`, next.imageKey);
  emit();
}

/** A document change outside the undo history (the component page's auto-save). */
export function patchDoc(fn) {
  const doc = structuredClone(state.doc);
  fn(doc);
  state = { ...state, doc };
  emit();
  persist();
}

// ---- the sample a custom listing's mockup prints (the real app's SamplePicker) ----------------
// Kept on the listing's gallery entry, like listing.yaml's media[].sample, so the saved project
// (and the Node renderer) see the same choice.
function withPicks(listings, picks) {
  return listings.map((l) => ({ ...l, images: l.images.map((i) => (picks[i.key] ? { ...i, sample: picks[i.key] } : i)) }));
}
export function setSamplePick(key, choice) {
  const picks = { ...(readJson(`${STORAGE}:picks`) ?? {}), [key]: choice };
  localStorage.setItem(`${STORAGE}:picks`, JSON.stringify(picks));
  state = { ...state, listings: withPicks(state.listings, { [key]: choice }) };
  emit();
  persist();
}

// ---- save state, for the app frame's "Saved" indicator -----------------------------------------
let saveState = { kind: "saved", at: Date.now() };
const saveListeners = new Set();
function setSave(next) {
  saveState = next;
  saveListeners.forEach((l) => l());
}
export function useSaveState() {
  return useSyncExternalStore(
    (fn) => {
      saveListeners.add(fn);
      return () => saveListeners.delete(fn);
    },
    () => saveState,
  );
}

/** A document change, undoable. Changes with the same `merge` key within a second fold into one step. */
export function commit(fn, merge = null) {
  const doc = structuredClone(state.doc);
  const result = fn(doc);
  const now = Date.now();
  const folds = merge && state.merge && state.merge.key === merge && now - state.merge.at < 1000;
  state = {
    ...state,
    doc,
    past: folds ? state.past : [...state.past.slice(-99), { doc: state.doc, ui: pick(state.ui) }],
    future: [],
    merge: merge ? { key: merge, at: now } : null,
  };
  emit();
  persist();
  return result;
}

const pick = (ui) => ({ selection: ui.selection, imageKey: ui.imageKey, listing: ui.listing, mode: ui.mode });

export function undo() {
  flushEditor();
  const prev = state.past.at(-1);
  if (!prev) return;
  state = { ...state, doc: prev.doc, past: state.past.slice(0, -1), future: [{ doc: state.doc, ui: pick(state.ui) }, ...state.future], merge: null, ui: { ...state.ui, ...prev.ui, editing: null } };
  emit();
  persist();
}

export function redo() {
  flushEditor();
  const next = state.future[0];
  if (!next) return;
  state = { ...state, doc: next.doc, future: state.future.slice(1), past: [...state.past, { doc: state.doc, ui: pick(state.ui) }], merge: null, ui: { ...state.ui, ...next.ui, editing: null } };
  emit();
  persist();
}

let timer = null;
let lastSaved = null;
function persist() {
  const { version, presets, images, fields } = state.doc;
  const body = JSON.stringify({ version, presets, images, fields, listings: state.listings });
  // Opening or closing a preset changes only the draft, which isn't saved: nothing to show.
  if (body === lastSaved) return;
  lastSaved = body;
  clearTimeout(timer);
  if (saveState.kind !== "saving") setSave({ kind: "saving" });
  timer = setTimeout(() => {
    timer = null;
    localStorage.setItem(STORAGE, JSON.stringify({ version, presets, images, fields }));
    fetch("/api/project", { method: "POST", body: lastSaved })
      .catch(() => {})
      // Held a moment so "Saving…" is readable after a quick change.
      .then(() => setTimeout(() => timer === null && setSave({ kind: "saved", at: Date.now() }), 350));
  }, 400);
}

export function resetAll() {
  localStorage.removeItem(STORAGE);
  localStorage.removeItem(OLD_STORAGE);
  location.reload();
}

// ---- reading helpers -------------------------------------------------------------------------

export const listingOf = (s, name = s.ui.listing) => s.listings.find((l) => l.name === name);
export function imageByKey(s, key) {
  for (const l of s.listings) {
    const image = l.images.find((i) => i.key === key);
    if (image) return { listing: l, image };
  }
  return null;
}
export const inPreset = (s) => s.ui.mode === "preset" && !!s.doc.draft;
/** The listing, gallery image and listing fields whose data fills references right now. */
export function ctxOf(s, key = inPreset(s) ? s.ui.previewKey ?? s.ui.imageKey : s.ui.imageKey) {
  const hit = imageByKey(s, key);
  return hit && { ...hit, fields: s.doc.fields?.[hit.listing.name] ?? EMPTY };
}
// One shared empty list, so store selectors return a stable value.
const EMPTY = Object.freeze([]);
export const fieldsOf = (s, listingName = s.ui.listing) => s.doc.fields?.[listingName] ?? EMPTY;
export const nodesOf = (s) => (inPreset(s) ? s.doc.draft.elements : s.doc.images[s.ui.imageKey]?.elements ?? EMPTY);
export const presetsOf = (s) => (inPreset(s) ? s.doc.presets.map((p) => (p.id === s.doc.draft.id ? s.doc.draft : p)) : s.doc.presets);

/** The node list a document change should edit (the draft preset's, or the current image's). */
export function nodesIn(doc, s = state) {
  if (s.ui.mode === "preset" && doc.draft) return doc.draft.elements;
  doc.images[s.ui.imageKey] ??= { elements: [] };
  return doc.images[s.ui.imageKey].elements;
}

/** Every image that uses a preset: [{ key, node }]. */
export function usagesOf(doc, presetId) {
  return Object.entries(doc.images).flatMap(([key, img]) => img.elements.filter((n) => n.type === "instance" && n.preset === presetId).map((node) => ({ key, node })));
}

export function toast(text, action = null) {
  setUi({ toast: { text, action, at: Date.now() } });
  const at = state.ui.toast.at;
  setTimeout(() => {
    if (state.ui.toast?.at === at) setUi({ toast: null });
  }, 4500);
}
