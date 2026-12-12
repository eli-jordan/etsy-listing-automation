// SPIKE, throwaway. Everything the UI can do to the document.
import { SIZE, newInstance, uid } from "../core/model.js";
import { detachInstance, tokensIn } from "../core/resolve.js";
import { commit, ctxOf, get, nodesIn, nodesOf, presetsOf, setUi, toast, undo, usagesOf } from "./store.js";

export const centre = () => {
  const s = get();
  if (s.ui.mode === "preset" && s.doc.draft) return { x: s.doc.draft.width / 2, y: s.doc.draft.height / 2 };
  return { x: SIZE / 2, y: SIZE / 2 };
};

export function select(ids) {
  setUi({ selection: ids, editing: null });
}

export function addNode(node, { edit = false } = {}) {
  commit((doc) => nodesIn(doc).push(node));
  setUi({ selection: [node.id], tool: "select", editing: edit ? { id: node.id } : null });
}

export function addPreset(preset, at = null) {
  const s = get();
  if (s.ui.mode === "preset") return toast("Finish editing this preset first");
  const pos = at ?? { x: SIZE * 0.72, y: SIZE * 0.72 };
  const scale = Math.min(1, (SIZE * 0.32) / Math.max(preset.width, preset.height));
  const node = { ...newInstance(preset, pos, Math.round(scale * 100) / 100), rotation: preset.category === "polaroid" ? -5 : 0 };
  addNode(node);
}

/** Patch one or more nodes. `patch` is an object or (node) => object. */
export function update(ids, patch, merge = null) {
  const set = new Set(ids);
  commit((doc) => {
    for (const n of nodesIn(doc)) if (set.has(n.id)) Object.assign(n, typeof patch === "function" ? patch(n) : patch);
  }, merge);
}

export function removeSelection() {
  const s = get();
  const set = new Set(s.ui.selection);
  if (!set.size) return;
  commit((doc) => {
    const list = nodesIn(doc);
    const keep = list.filter((n) => !set.has(n.id));
    list.splice(0, list.length, ...keep);
  });
  setUi({ selection: [], editing: null });
}

let clipboard = [];
export function copySelection() {
  const s = get();
  const set = new Set(s.ui.selection);
  clipboard = structuredClone(nodesOf(s).filter((n) => set.has(n.id)));
  if (clipboard.length) toast(`Copied ${clipboard.length === 1 ? "1 item" : `${clipboard.length} items`}`);
}

export function paste(offset = 48) {
  if (!clipboard.length) return;
  const s = get();
  const inPresetMode = s.ui.mode === "preset";
  const items = clipboard
    .filter((n) => !(inPresetMode && n.type === "instance"))
    .map((n) => ({ ...structuredClone(n), id: uid(n.type === "instance" ? "inst" : n.type), x: n.x + offset, y: n.y + offset }));
  if (!items.length) return toast("Presets can't go inside a preset");
  commit((doc) => nodesIn(doc).push(...items));
  clipboard = items.map((n) => structuredClone(n));
  setUi({ selection: items.map((n) => n.id), editing: null });
}

export function duplicate() {
  const saved = clipboard;
  copySelection();
  paste(36);
  clipboard = saved;
  setUi({ toast: null });
}

export function reorder(direction) {
  const s = get();
  const set = new Set(s.ui.selection);
  if (!set.size) return;
  commit((doc) => {
    const list = nodesIn(doc);
    const picked = list.filter((n) => set.has(n.id));
    const rest = list.filter((n) => !set.has(n.id));
    if (direction === "front") list.splice(0, list.length, ...rest, ...picked);
    else if (direction === "back") list.splice(0, list.length, ...picked, ...rest);
    else {
      const step = direction === "forward" ? 1 : -1;
      const order = [...list];
      const idxs = order.map((n, i) => (set.has(n.id) ? i : -1)).filter((i) => i >= 0);
      if (step > 0) idxs.reverse();
      for (const i of idxs) {
        const j = i + step;
        if (j < 0 || j >= order.length || set.has(order[j].id)) continue;
        [order[i], order[j]] = [order[j], order[i]];
      }
      list.splice(0, list.length, ...order);
    }
  });
}

/** Set (or with `undefined`, reset) one variable on a linked instance. */
export function setVariable(instanceId, name, value, merge = true) {
  commit(
    (doc) => {
      const node = nodesIn(doc).find((n) => n.id === instanceId);
      if (!node) return;
      node.values = { ...node.values };
      if (value === undefined) delete node.values[name];
      else node.values[name] = value;
    },
    merge ? `var:${instanceId}:${name}` : null,
  );
}

/** "Edit freely": unlink an instance into plain elements. */
export function detach(instanceId) {
  const s = get();
  const node = nodesOf(s).find((n) => n.id === instanceId);
  const preset = presetsOf(s).find((p) => p.id === node?.preset);
  if (!node || !preset) return;
  const parts = detachInstance(node, preset, ctxOf(s), (t) => uid(t));
  commit((doc) => {
    const list = nodesIn(doc);
    const i = list.findIndex((n) => n.id === instanceId);
    list.splice(i, 1, ...parts);
  });
  setUi({ selection: parts.map((p) => p.id) });
  toast(`Unlinked from ${preset.name}. Its parts are now free to edit.`, { label: "Undo", run: undo });
}

/** Turn plain selected elements into a new preset, put a linked instance in their place, and open it. */
export function saveAsPreset(name, bbox) {
  const s = get();
  const set = new Set(s.ui.selection);
  const picked = nodesOf(s).filter((n) => set.has(n.id));
  if (!picked.length) return;
  if (picked.some((n) => n.type === "instance")) return toast("Unlink presets in the selection first (Edit freely)");
  const pad = 8;
  const x0 = bbox.x - pad;
  const y0 = bbox.y - pad;
  const preset = {
    id: uid("preset"),
    name: name || "My preset",
    category: "custom",
    width: Math.round(bbox.width + pad * 2),
    height: Math.round(bbox.height + pad * 2),
    elements: picked.map((n) => ({ ...structuredClone(n), id: uid(n.type), x: n.x - x0, y: n.y - y0 })),
    variables: [],
  };
  const instance = { ...newInstance(preset, { x: x0 + preset.width / 2, y: y0 + preset.height / 2 }), scale: 1 };
  commit((doc) => {
    doc.presets.push(preset);
    const list = nodesIn(doc);
    const first = list.findIndex((n) => set.has(n.id));
    const rest = list.filter((n) => !set.has(n.id));
    rest.splice(Math.min(first, rest.length), 0, instance);
    list.splice(0, list.length, ...rest);
  });
  setUi({ selection: [instance.id] });
  openPreset(preset.id);
  toast(`Saved "${preset.name}". Mark what should change per image as variables.`);
}

// ---- preset editing ---------------------------------------------------------------------------

export function openPreset(presetId, previewKey = null) {
  const s = get();
  const preset = s.doc.presets.find((p) => p.id === presetId);
  if (!preset) return;
  commit((doc) => {
    doc.draft = structuredClone(preset);
  });
  const usage = usagesOf(s.doc, presetId);
  setUi({
    mode: "preset",
    selection: [],
    editing: null,
    tool: "select",
    returnTo: { imageKey: s.ui.imageKey, listing: s.ui.listing, selection: s.ui.selection },
    previewKey: previewKey ?? (usage.find((u) => u.key === s.ui.imageKey) ?? usage[0])?.key ?? s.ui.imageKey,
  });
}

export function closePreset(save) {
  const s = get();
  const draft = s.doc.draft;
  const count = draft ? usagesOf(s.doc, draft.id).length : 0;
  commit((doc) => {
    if (save && doc.draft) {
      const i = doc.presets.findIndex((p) => p.id === doc.draft.id);
      doc.presets[i] = doc.draft;
    }
    doc.draft = null;
  });
  const back = s.ui.returnTo ?? {};
  setUi({ mode: "image", selection: back.selection ?? [], editing: null, previewKey: null, ...("imageKey" in back ? { imageKey: back.imageKey, listing: back.listing } : {}) });
  if (save && draft) toast(count ? `Saved ${draft.name}. Updated ${count} linked image${count === 1 ? "" : "s"}.` : `Saved ${draft.name}.`);
}

export function draftCommit(fn, merge = null) {
  commit((doc) => doc.draft && fn(doc.draft), merge);
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "value";

export function uniqueVarName(draft, base) {
  let name = slug(base);
  let n = 2;
  while (draft.variables.some((v) => v.name === name)) name = `${slug(base)}_${n++}`;
  return name;
}

/** Bind an element property to a (new or existing) variable in the draft preset. */
export function bindProp(elementId, prop, kind, varName, current, label) {
  draftCommit((d) => {
    const el = d.elements.find((e) => e.id === elementId);
    if (!el) return;
    let name = varName;
    if (!name) {
      name = uniqueVarName(d, label);
      d.variables.push({ name, label, kind, default: current ?? null });
    }
    if (prop === "text") {
      el.text = `{{${name}}}`;
      el.bind = { ...(el.bind ?? {}) };
      delete el.bind.text;
    } else el.bind = { ...(el.bind ?? {}), [prop]: name };
  });
}

export function unbindProp(elementId, prop, valueNow) {
  draftCommit((d) => {
    const el = d.elements.find((e) => e.id === elementId);
    if (!el) return;
    if (prop === "text") el.text = valueNow;
    else {
      const bind = { ...(el.bind ?? {}) };
      delete bind[prop];
      el.bind = bind;
      if (valueNow !== undefined) el[prop] = valueNow;
    }
  });
}

export function updateVariable(name, patch, merge = null) {
  draftCommit((d) => {
    const v = d.variables.find((x) => x.name === name);
    if (v) Object.assign(v, patch);
  }, merge);
}

export function removeVariable(name) {
  draftCommit((d) => {
    d.variables = d.variables.filter((v) => v.name !== name);
    for (const el of d.elements) {
      if (el.bind) for (const [k, v] of Object.entries(el.bind)) if (v === name) delete el.bind[k];
    }
  });
}

export const variableInUse = (draft, name) =>
  draft.elements.some((el) => Object.values(el.bind ?? {}).includes(name) || (el.type === "text" && tokensIn(el.text).includes(name)));

export function renamePreset(name) {
  draftCommit((d) => {
    d.name = name;
  }, "preset-name");
}

export function goToImage(key) {
  const s = get();
  const hit = s.listings.find((l) => l.images.some((i) => i.key === key));
  setUi({ imageKey: key, listing: hit?.name ?? s.ui.listing, selection: [], editing: null });
}

// ---- the presets view (Listings | Presets) ----------------------------------------------------

export function draftChanged(s = get()) {
  const draft = s.doc.draft;
  if (!draft) return false;
  return JSON.stringify(s.doc.presets.find((p) => p.id === draft.id)) !== JSON.stringify(draft);
}

/** Runs `then` once the open preset is closed; asks first when it has unsaved changes. */
function leavePreset(then) {
  const s = get();
  if (s.ui.mode !== "preset") return then();
  if (draftChanged(s))
    return toast(`${s.doc.draft.name} has unsaved changes.`, {
      label: "Discard",
      run: () => {
        closePreset(false);
        then();
      },
    });
  closePreset(false);
  then();
}

export function showView(view) {
  const s = get();
  if (view === s.ui.view) return;
  if (view === "presets") {
    setUi({ view: "presets", selection: [], tool: "select" });
    if (s.ui.mode !== "preset" && s.doc.presets.length) openPreset(s.doc.presets[0].id);
    return;
  }
  leavePreset(() => setUi({ view: "listings" }));
}

/** Pick a preset in the presets view: open it in the preset editor. */
export function switchPreset(id) {
  const s = get();
  if (s.ui.mode === "preset" && s.doc.draft?.id === id) return;
  leavePreset(() => {
    setUi({ view: "presets" });
    openPreset(id);
  });
}

export function newPreset() {
  leavePreset(() => {
    const s = get();
    const taken = new Set(s.doc.presets.map((p) => p.name));
    let name = "New preset";
    for (let n = 2; taken.has(name); n++) name = `New preset ${n}`;
    const preset = { id: uid("preset"), name, category: "custom", width: 800, height: 600, elements: [], variables: [] };
    commit((doc) => doc.presets.push(preset));
    setUi({ view: "presets" });
    openPreset(preset.id);
  });
}

/** Save or discard from the preset bar. In the presets view the preset stays open afterwards. */
export function finishPreset(save) {
  const s = get();
  const id = s.doc.draft?.id;
  closePreset(save);
  if (s.ui.view === "presets" && id) openPreset(id);
}
