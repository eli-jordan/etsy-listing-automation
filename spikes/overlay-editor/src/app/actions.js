// SPIKE, throwaway. Everything the UI can do to the document.
import { KIND_DEFAULTS, SIZE, attrsOf, newInstance, uid } from "../core/model.js";
import { isRef, parse, refsIn, renameRefs, serialize, singleRef } from "../core/refs.js";
import { detachInstance } from "../core/resolve.js";
import { commit, ctxOf, get, nodesIn, nodesOf, patchDoc, presetsOf, setUi, toast, undo, usagesOf } from "./store.js";

// The app-frame mockup (src/shell) plugs in here: "Edit component" opens the component's own page.
export const shellHooks = { editComponent: null };

/** "Edit component": the component page in the app frame, else the in-editor preset mode. */
export function editComponent(presetId) {
  if (shellHooks.editComponent) return shellHooks.editComponent(presetId);
  openPreset(presetId);
}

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
  if (s.ui.mode === "preset") return toast("Finish editing this component first");
  const pos = at ?? { x: SIZE * 0.72, y: SIZE * 0.72 };
  const scale = Math.min(1, (SIZE * 0.32) / Math.max(preset.width, preset.height));
  const node = { ...newInstance(preset, pos, Math.round(scale * 100) / 100), rotation: preset.category === "polaroid" ? -5 : 0 };
  addNode(node);
}

// ---- groups: members share a `groupId` and sit next to each other in the stacking order ----------

/** `ids` plus every member of any group they belong to. */
export function withGroups(ids, nodes = nodesOf(get())) {
  const groups = new Set(nodes.filter((n) => ids.includes(n.id) && n.groupId).map((n) => n.groupId));
  return [...new Set([...ids, ...nodes.filter((n) => groups.has(n.groupId)).map((n) => n.id)])];
}

/** The group id when the selection is exactly one whole group, else null. */
export function selectedGroup(s = get()) {
  const nodes = nodesOf(s);
  const picked = nodes.filter((n) => s.ui.selection.includes(n.id));
  const g = picked[0]?.groupId;
  if (!g || picked.some((n) => n.groupId !== g)) return null;
  return nodes.filter((n) => n.groupId === g).length === picked.length ? g : null;
}

/** Group the selection (Ctrl G). Groups don't nest: grouping groups merges them into one. */
export function groupSelection() {
  const s = get();
  const ids = withGroups(s.ui.selection);
  if (ids.length < 2) return;
  const set = new Set(ids);
  const groupId = uid("group");
  commit((doc) => {
    const list = nodesIn(doc);
    const picked = list.filter((n) => set.has(n.id));
    const top = list.findLastIndex((n) => set.has(n.id));
    const below = list.slice(0, top + 1).filter((n) => !set.has(n.id));
    const above = list.slice(top + 1);
    for (const n of picked) n.groupId = groupId;
    list.splice(0, list.length, ...below, ...picked, ...above);
  });
  setUi({ selection: ids });
}

/** Ungroup (Ctrl Shift G): every group the selection touches. */
export function ungroupSelection() {
  const s = get();
  const groups = new Set(nodesOf(s).filter((n) => s.ui.selection.includes(n.id) && n.groupId).map((n) => n.groupId));
  if (!groups.size) return;
  commit((doc) => {
    for (const n of nodesIn(doc)) if (groups.has(n.groupId)) delete n.groupId;
  });
}

/** Patch one or more nodes. `patch` is an object or (node) => object. */
export function update(ids, patch, merge = null) {
  const set = new Set(ids);
  commit((doc) => {
    for (const n of nodesIn(doc)) if (set.has(n.id)) Object.assign(n, typeof patch === "function" ? patch(n) : patch);
  }, merge);
}

export function removeSelection() {
  removeNodes(get().ui.selection);
}

/** Delete these layers (top-level nodes of the image or the open component). */
export function removeNodes(ids) {
  const set = new Set(ids);
  if (!set.size) return;
  commit((doc) => {
    const list = nodesIn(doc);
    const keep = list.filter((n) => !set.has(n.id));
    list.splice(0, list.length, ...keep);
  });
  const s = get();
  setUi({ selection: s.ui.selection.filter((id) => !set.has(id)), editing: null });
}

/** Show or hide layers. A hidden layer isn't drawn on the canvas or in renders. */
export function setVisible(ids, visible) {
  update(ids, { visible });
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
  // Pasted groups are new groups.
  const fresh = new Map();
  for (const n of items) if (n.groupId) n.groupId = fresh.get(n.groupId) ?? fresh.set(n.groupId, uid("group")).get(n.groupId);
  if (!items.length) return toast("Components can't go inside a component");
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
  // The parts stay together as a group: click moves them as one, double-click picks a part.
  const groupId = uid("group");
  const parts = detachInstance(node, preset, ctxOf(s), (t) => uid(t)).map((p) => ({ ...p, groupId }));
  commit((doc) => {
    const list = nodesIn(doc);
    const i = list.findIndex((n) => n.id === instanceId);
    list.splice(i, 1, ...parts);
  });
  setUi({ selection: parts.map((p) => p.id) });
  toast(`Detached from ${preset.name}. Its parts are a group: double-click one to change it.`, { label: "Undo", run: undo });
}

/** Turn plain selected elements into a new preset, put a linked instance in their place, and open it. */
export function saveAsPreset(name, bbox) {
  const s = get();
  const set = new Set(s.ui.selection);
  const picked = nodesOf(s).filter((n) => set.has(n.id));
  if (!picked.length) return;
  if (picked.some((n) => n.type === "instance")) return toast("Detach components in the selection first");
  const pad = 8;
  const x0 = bbox.x - pad;
  const y0 = bbox.y - pad;
  const preset = {
    id: uid("preset"),
    name: name || "My preset",
    category: "custom",
    width: Math.round(bbox.width + pad * 2),
    height: Math.round(bbox.height + pad * 2),
    elements: picked.map(({ groupId: _g, ...n }) => ({ ...structuredClone(n), id: uid(n.type), x: n.x - x0, y: n.y - y0 })),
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
  editComponent(preset.id);
  toast(`Saved "${preset.name}". Add variables, then bind any setting to one with { }.`);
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
      // Variables renamed while editing: linked images keep their values under the new names.
      for (const [from, to] of doc.draft.renames ?? [])
        for (const img of Object.values(doc.images))
          for (const n of img.elements)
            if (n.type === "instance" && n.preset === doc.draft.id && Object.hasOwn(n.values ?? {}, from)) {
              n.values[to] = n.values[from];
              delete n.values[from];
            }
      delete doc.draft.renames;
      const i = doc.presets.findIndex((p) => p.id === doc.draft.id);
      doc.presets[i] = doc.draft;
    }
    doc.draft = null;
  });
  const back = s.ui.returnTo ?? {};
  setUi({ mode: "image", selection: back.selection ?? [], editing: null, previewKey: null, ...("imageKey" in back ? { imageKey: back.imageKey, listing: back.listing } : {}) });
  if (save && draft) toast(count ? `Saved ${draft.name}. Updated ${count} linked image${count === 1 ? "" : "s"}.` : `Saved ${draft.name}.`);
}

/** Auto-save for the component page: copy the open draft into the presets, outside the undo
 *  history, so linked images follow at once. Renamed variables carry their values over. */
export function syncDraft() {
  if (!draftChanged()) return false;
  patchDoc((doc) => {
    for (const [from, to] of doc.draft.renames ?? [])
      for (const img of Object.values(doc.images))
        for (const n of img.elements)
          if (n.type === "instance" && n.preset === doc.draft.id && Object.hasOwn(n.values ?? {}, from)) {
            n.values[to] = n.values[from];
            delete n.values[from];
          }
    delete doc.draft.renames;
    const i = doc.presets.findIndex((p) => p.id === doc.draft.id);
    doc.presets[i] = structuredClone(doc.draft);
  });
  return true;
}

export function draftCommit(fn, merge = null) {
  commit((doc) => doc.draft && fn(doc.draft), merge);
}

export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "value";

function uniqueName(list, base, except = null) {
  let name = slug(base);
  for (let n = 2; list.some((v) => v.name === name && v !== except); n++) name = `${slug(base)}_${n}`;
  return name;
}

/** Rewrite references in every attribute of an element (text included). */
function renameInElement(el, from, to) {
  for (const a of attrsOf(el.type)) if (typeof el[a.key] === "string") el[a.key] = renameRefs(el[a.key], from, to);
}

/** Drop references to `path` from an element: a bound attribute gets `fallback(attr)`, text loses the chip. */
function dropInElement(el, path, fallback) {
  for (const a of attrsOf(el.type)) {
    const v = el[a.key];
    if (typeof v !== "string") continue;
    if (a.key === "text") el.text = serialize(parse(v).filter((p) => p.ref !== path));
    else if (singleRef(v) === path) el[a.key] = fallback(a);
  }
}

// ---- preset variables (declared up front in the preset editor) ---------------------------------

const KIND_LABELS = { text: "Text", number: "Number", colour: "Colour", image: "Image", visible: "Show" };

export function addVariable(kind = "text") {
  let name = null;
  draftCommit((d) => {
    const taken = new Set(d.variables.map((v) => v.label));
    let label = KIND_LABELS[kind];
    for (let n = 2; taken.has(label); n++) label = `${KIND_LABELS[kind]} ${n}`;
    name = uniqueName(d.variables, label);
    d.variables.push({ name, label, kind, default: KIND_DEFAULTS[kind] });
  });
  return name;
}

/** Rename a variable: its label, and the name its references use. Linked images' values follow on save. */
export function renameVariable(name, label) {
  draftCommit((d) => {
    const v = d.variables.find((x) => x.name === name);
    if (!v) return;
    v.label = label;
    const next = uniqueName(d.variables, label || v.name, v);
    if (next === v.name) return;
    for (const el of d.elements) renameInElement(el, `var.${v.name}`, `var.${next}`);
    d.renames = [...(d.renames ?? []), [v.name, next]];
    v.name = next;
  }, `label:${name}`);
}

export function setVariableKind(name, kind) {
  draftCommit((d) => {
    const v = d.variables.find((x) => x.name === name);
    if (!v || v.kind === kind) return;
    v.kind = kind;
    v.default = KIND_DEFAULTS[kind];
  });
}

export function setVariableDefault(name, value, merge = true) {
  draftCommit((d) => {
    const v = d.variables.find((x) => x.name === name);
    if (v) v.default = value;
  }, merge ? `def:${name}` : null);
}

export function moveVariable(name, step) {
  draftCommit((d) => {
    const i = d.variables.findIndex((v) => v.name === name);
    const j = i + step;
    if (i < 0 || j < 0 || j >= d.variables.length) return;
    [d.variables[i], d.variables[j]] = [d.variables[j], d.variables[i]];
  });
}

/** Remove a variable; whatever used it keeps the value it showed by default. */
export function removeVariable(name) {
  draftCommit((d) => {
    const v = d.variables.find((x) => x.name === name);
    d.variables = d.variables.filter((x) => x.name !== name);
    const literal = v && !isRef(v.default) && v.default !== null && v.default !== undefined ? v.default : null;
    for (const el of d.elements)
      dropInElement(el, `var.${name}`, (a) => {
        if (literal === null) return a.default;
        return a.factor && typeof literal === "number" ? literal / a.factor : literal;
      });
  });
}

export const variableInUse = (draft, name) => draft.elements.some((el) => attrsOf(el.type).some((a) => refsIn(el[a.key]).includes(`var.${name}`)));

/** Bind (or with null, unbind to `literal`) any attribute of an element to one reference. */
export function setAttr(elementId, key, value, merge = null) {
  update([elementId], { [key]: value }, merge ? `${elementId}:${merge}` : null);
}

// ---- listing fields ------------------------------------------------------------------------------

function fieldsIn(doc, listing) {
  doc.fields ??= {};
  doc.fields[listing] ??= [];
  return doc.fields[listing];
}

export function addField(listing, kind = "text") {
  let name = null;
  commit((doc) => {
    const list = fieldsIn(doc, listing);
    const taken = new Set(list.map((f) => f.label));
    let label = "New field";
    for (let n = 2; taken.has(label); n++) label = `New field ${n}`;
    name = uniqueName(list, label);
    list.push({ name, label, kind, value: KIND_DEFAULTS[kind] });
  });
  return name;
}

/** Every expression a listing's images and fields hold, to rewrite one reference everywhere. */
function eachExpression(doc, listing, listings, fn) {
  const keys = listings.find((l) => l.name === listing)?.images.map((i) => i.key) ?? [];
  for (const key of keys)
    for (const node of doc.images[key]?.elements ?? []) {
      if (node.type === "instance") for (const k of Object.keys(node.values ?? {})) node.values[k] = fn(node.values[k]);
      else for (const a of attrsOf(node.type)) node[a.key] = fn(node[a.key]);
    }
  for (const f of fieldsIn(doc, listing)) f.value = fn(f.value);
}

export function renameField(listing, name, label) {
  const s = get();
  commit((doc) => {
    const list = fieldsIn(doc, listing);
    const f = list.find((x) => x.name === name);
    if (!f) return;
    f.label = label;
    const next = uniqueName(list, label || f.name, f);
    if (next === f.name) return;
    eachExpression(doc, listing, s.listings, (v) => renameRefs(v, `listing.field.${f.name}`, `listing.field.${next}`));
    f.name = next;
  }, `field-label:${listing}:${name}`);
}

export function setFieldKind(listing, name, kind) {
  commit((doc) => {
    const f = fieldsIn(doc, listing).find((x) => x.name === name);
    if (f && f.kind !== kind) Object.assign(f, { kind, value: KIND_DEFAULTS[kind] });
  });
}

export function setFieldValue(listing, name, value, merge = true) {
  commit(
    (doc) => {
      const f = fieldsIn(doc, listing).find((x) => x.name === name);
      if (f) f.value = value;
    },
    merge ? `field:${listing}:${name}` : null,
  );
}

export function removeField(listing, name) {
  commit((doc) => {
    doc.fields[listing] = fieldsIn(doc, listing).filter((f) => f.name !== name);
  });
}

export function renamePreset(name) {
  draftCommit((d) => {
    d.name = name;
  }, "preset-name");
}

/** Resize the component's canvas around its centre, so its parts and its copies on images stay put. */
export function resizePreset(width, height) {
  draftCommit((d) => {
    const w = Math.max(50, Math.min(SIZE, Math.round(width ?? d.width)));
    const h = Math.max(50, Math.min(SIZE, Math.round(height ?? d.height)));
    const dx = (w - d.width) / 2;
    const dy = (h - d.height) / 2;
    for (const el of d.elements) {
      if (typeof el.x === "number") el.x += dx;
      if (typeof el.y === "number") el.y += dy;
    }
    d.width = w;
    d.height = h;
  }, "preset-size");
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

/** A new empty component, without opening it (the component page opens it by its route). Size it in its editor. */
export function createComponent() {
  const taken = new Set(get().doc.presets.map((p) => p.name));
  let name = "New component";
  for (let n = 2; taken.has(name); n++) name = `New component ${n}`;
  const preset = { id: uid("preset"), name, category: "custom", width: 800, height: 600, elements: [], variables: [] };
  commit((doc) => doc.presets.push(preset));
  return preset.id;
}

/** Delete a component. Copies on images are detached first (into grouped plain elements), so no image changes. */
export function deleteComponent(presetId) {
  const s = get();
  const preset = s.doc.presets.find((p) => p.id === presetId);
  if (!preset) return;
  const detached = usagesOf(s.doc, presetId).map(({ key, node }) => {
    const groupId = uid("group");
    return { key, id: node.id, parts: detachInstance(node, preset, ctxOf(s, key), (t) => uid(t)).map((p) => ({ ...p, groupId })) };
  });
  commit((doc) => {
    for (const { key, id, parts } of detached) {
      const list = doc.images[key].elements;
      list.splice(list.findIndex((n) => n.id === id), 1, ...parts);
    }
    doc.presets = doc.presets.filter((p) => p.id !== presetId);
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
