// SPIKE, throwaway. One store: the document (presets, images, the preset being edited) with an undo
// history, plus UI state that isn't undone.
import { useSyncExternalStore } from "react";
import { SEED_IMAGES, SEED_PRESETS } from "../core/seeds.js";

const STORAGE = "overlay-spike-v3";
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

export function init(listings) {
  let doc = null;
  try {
    doc = JSON.parse(localStorage.getItem(STORAGE));
  } catch {
    doc = null;
  }
  doc ??= { presets: structuredClone(SEED_PRESETS), images: structuredClone(SEED_IMAGES), draft: null };
  doc.draft = null;
  const saved = localStorage.getItem(`${STORAGE}:at`) ?? "";
  const first = listings.find((l) => l.images.some((i) => i.key === saved)) ?? listings[0];
  const imageKey = first.images.some((i) => i.key === saved) ? saved : first.images[0].key;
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
function persist() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const { presets, images } = state.doc;
    localStorage.setItem(STORAGE, JSON.stringify({ presets, images }));
    fetch("/api/project", { method: "POST", body: JSON.stringify({ presets, images, listings: state.listings }) }).catch(() => {});
  }, 400);
}

export function resetAll() {
  localStorage.removeItem(STORAGE);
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
/** The listing and gallery image whose data fills variables right now. */
export const ctxOf = (s) => imageByKey(s, inPreset(s) ? s.ui.previewKey ?? s.ui.imageKey : s.ui.imageKey);
export const nodesOf = (s) => (inPreset(s) ? s.doc.draft.elements : s.doc.images[s.ui.imageKey]?.elements ?? []);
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
