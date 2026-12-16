import { ApiError } from "../../api/client";
import type { SaveStatus } from "../../components/ui/SaveState";
import { type Clock, WRITTEN, WriteLoop } from "../../hooks/writeLoop";
import { Listeners } from "../../hooks/listeners";
import { errorMessage } from "../../errors";
import { KIND_DEFAULTS, KINDS, uid } from "../core/model";
import {
  detach,
  group,
  paste,
  PASTE_OFFSET,
  reKindField,
  removeField,
  renameField,
  reorder,
  ungroup,
  unlocked,
  withGroups,
  renameVariable,
  removeVariable,
  reKindVariable,
  resizeComponent,
} from "../core/ops";
import type { Component, Context, Element, Field, Kind, Layer, Value } from "../core/types";
import { moved } from "./gestures";
import type { EditorDocument, SavedDocument } from "./savedDocument";

/** An image's undo history, for the editor that next opens the image. */
export interface KeptHistory {
  version: string;
  document: EditorDocument;
  past: EditorDocument[];
  future: EditorDocument[];
}
export class Clipboard {
  private layers: Layer[] = [];
  /** How many times the layers stand on each image, so that no copy hides the one before. */
  private readonly standing = new Map<string, number>();

  copy(layers: Layer[], image: string) {
    this.layers = layers;
    this.standing.clear();
    this.standing.set(image, 1);
  }

  /** New copies for `image`: where they were copied from, or further on for each already there. */
  paste(image: string, newId: (prefix?: string) => string): Layer[] {
    const times = this.standing.get(image) ?? 0;
    this.standing.set(image, times + 1);
    return paste(this.layers, newId, times * PASTE_OFFSET);
  }
}

export interface EditorOptions {
  clock?: Clock;
  newId?: (prefix?: string) => string;
  history?: KeptHistory;
  /** Shared by the editors layers can be copied between, each known to it by its `image`. */
  clipboard?: Clipboard;
  image?: string;
}

/** The dock's tools (interactions.md, *Canvas*): V, T, I, S, R, L. */
export type Tool = "select" | "text" | "image" | "sticker" | "shape" | "component";

export interface EditorState extends EditorDocument {
  selection: string[];
  tool: Tool;
  shape: string;
  shapeMenu: boolean;
  editing: { id: string; child?: string } | null;
  status: SaveStatus;
  /** Leaving was held because these edits aren't saved: leaving again gives them up. */
  told: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

/** How soon an edit must follow another of the same setting to be undone with it. */
const JOIN_MS = 1000;
const PENDING: SaveStatus = { kind: "pending", message: "Unsaved changes" };
const SAVED: SaveStatus = { kind: "saved" };
const IMAGE_CONFLICT =
  "The image or listing changed somewhere else. Your pending edits are kept here. Earlier file saves may already be on disk.";
const COMPONENT_CONFLICT = "This component changed somewhere else. Your edits are kept here.";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** `fresh` with the edits that turned `base` into `mine`. */
function withFieldEdits(fresh: Field[], base: Field[], mine: Field[]): Field[] {
  const before = new Map(base.map((field) => [field.name, field]));
  const edited = new Map(
    mine.filter((field) => !same(field, before.get(field.name))).map((f) => [f.name, f]),
  );
  const kept = new Set(mine.map((field) => field.name));
  const known = new Set(fresh.map((field) => field.name));
  return [
    ...fresh
      .filter(({ name }) => kept.has(name) || !before.has(name))
      .map((field) => edited.get(field.name) ?? field),
    ...mine.filter(({ name }) => edited.has(name) && !known.has(name) && !before.has(name)),
  ];
}
/** What can still be undone once other images were edited: nothing up to the last rename, which
 * rewrote their layers too, and over the listing's fields as they are now. */
function carried({ document, past, future }: KeptHistory, fields: Field[]) {
  const since = (documents: EditorDocument[]) =>
    documents
      .slice(documents.map(({ files }) => files !== document.files).lastIndexOf(true) + 1)
      .map((earlier) => ({
        ...earlier,
        files: {},
        fields: withFieldEdits(fields, document.fields, earlier.fields),
      }));
  return { past: since(past), future: since(future) };
}
/** The first free `<prefix>_<n>`, with the label a new value of this kind starts with. */
const unnamed = (prefix: string, kind: Kind, taken: { name: string }[] = []) => {
  let index = 1;
  while (taken.some(({ name }) => name === `${prefix}_${index}`)) index++;
  return { name: `${prefix}_${index}`, label: `${KINDS[kind].label} ${index}`, kind };
};
const without = <T extends object>(object: T, key: string): T =>
  Object.fromEntries(Object.entries(object).filter(([k]) => k !== key)) as T;

/** One document's selection, edits and history, and when it saves. */
export class LayerEditor {
  private state: EditorState;
  private past: EditorDocument[] = [];
  private future: EditorDocument[] = [];
  private readonly clipboard: Clipboard;
  private readonly image: string;
  /** The field the last edit typed into: an edit to it soon after joins the same undo step. */
  private merging: { key: string; at: number } | null = null;
  private conflicted = false;
  private renaming: Promise<void> | null = null;
  private leaving: Promise<boolean> | null = null;
  private readonly listeners = new Listeners();
  private readonly loop: WriteLoop<EditorDocument>;
  /** The listing's fields as this document last saved or loaded them. */
  private savedFields: Field[];
  private readonly newId: (prefix?: string) => string;

  constructor(
    private readonly saved: SavedDocument,
    { clock, newId = uid, history, clipboard, image = "" }: EditorOptions = {},
  ) {
    this.clipboard = clipboard ?? new Clipboard();
    this.image = image;
    if (history?.version === saved.version)
      ({ past: this.past, future: this.future } = carried(history, saved.opened.fields));
    this.newId = newId;
    this.savedFields = saved.opened.fields;
    this.state = {
      ...saved.opened,
      selection: [],
      tool: "select",
      shape: "rect",
      shapeMenu: false,
      editing: null,
      status: SAVED,
      told: false,
      ...this.steps(),
    };
    this.loop = new WriteLoop<EditorDocument>({
      send: (document) => this.send(document),
      merge: (_older, newer) => newer,
      failed: (error) => this.failed(error),
      ...(clock ? { clock } : {}),
    });
  }

  subscribe = this.listeners.subscribe;

  snapshot = () => this.state;

  select = (ids: string[], { group: whole = false }: { group?: boolean } = {}) => {
    const selection = whole ? withGroups(ids, this.state.layers) : ids;
    if (!same(selection, this.state.selection) || this.state.editing)
      this.show({ selection, editing: null });
  };

  setTool = (tool: Tool) => {
    if (this.state.component && tool === "component") return;
    this.show({
      tool,
      shapeMenu: tool === "shape",
      editing: null,
      selection: tool === "select" ? this.state.selection : [],
    });
  };

  setShape = (shape: string) => this.show({ shape, shapeMenu: false });

  renameComponent = (name: string) => this.changeComponent((c) => ({ ...c, name }), "name");

  resizeComponent = (width: number, height: number) =>
    this.changeComponent((c) => resizeComponent(c, width, height), "size");

  addVariable = (kind: Kind) => {
    const added = unnamed("variable", kind, this.state.component?.variables);
    this.changeComponent(
      (c) => ({ ...c, variables: [...c.variables, { ...added, default: KIND_DEFAULTS[kind] }] }),
      undefined,
      (keys) => ({ ...keys, [added.name]: this.newId("var") }),
    );
  };

  setVariableDefault = (name: string, value: Value) =>
    this.changeComponent(
      (c) => ({
        ...c,
        variables: c.variables.map((v) => (v.name === name ? { ...v, default: value } : v)),
      }),
      `variable.${name}`,
    );

  renameVariable = (name: string, label: string) => {
    const at = this.state.component?.variables.findIndex((v) => v.name === name) ?? -1;
    if (at < 0 || !label.trim()) return;
    this.changeComponent(
      (c) => renameVariable(c, name, label.trim()),
      undefined,
      (keys, { variables }) => ({
        ...without(keys, name),
        [variables[at]?.name ?? name]: keys[name] ?? name,
      }),
    );
  };

  reKindVariable = (name: string, kind: Kind) =>
    this.changeComponent((c) => reKindVariable(c, name, kind));

  removeVariable = (name: string) =>
    this.changeComponent(
      (c) => removeVariable(c, name),
      undefined,
      (keys) => without(keys, name),
    );

  moveVariable = (name: string, step: 1 | -1) =>
    this.changeComponent((c) => {
      const from = c.variables.findIndex((v) => v.name === name);
      const moved = c.variables[from];
      const to = from + step;
      if (!moved || to < 0 || to >= c.variables.length) return c;
      const variables = c.variables.filter((v) => v !== moved);
      variables.splice(to, 0, moved);
      return { ...c, variables };
    });

  setFieldValue = (name: string, value: Value) =>
    this.changeFields(
      (fields) => fields.map((field) => (field.name === name ? { ...field, value } : field)),
      `field.${name}`,
    );

  addField = (kind: Kind) =>
    this.changeFields((fields) => [
      ...fields,
      { ...unnamed("field", kind, fields), value: KIND_DEFAULTS[kind] },
    ]);

  reKindField = (name: string, kind: Kind) =>
    this.changeFields((fields) => reKindField(fields, name, kind));

  removeField = (name: string) => this.changeFields((fields) => removeField(fields, name));

  renameField = (name: string, label: string): Promise<void> => {
    const renaming = this.renameEverywhere(name, label).finally(() => {
      if (this.renaming === renaming) this.renaming = null;
    });
    this.renaming = renaming;
    return renaming;
  };

  private async renameEverywhere(name: string, label: string) {
    if (!label.trim()) return;
    const settled = await this.flush();
    if (!settled.written) throw new Error(settled.message);
    const base = this.savedFields;
    const read = await this.saved.readListing();
    const fresh = { ...read, fields: withFieldEdits(read.fields, base, this.state.fields) };
    this.show(fresh);
    const result = renameField(
      fresh.fields,
      { ...fresh.files, "": this.state.layers },
      name,
      label.trim(),
    );
    this.commit(result.files[""] ?? [], this.state.selection, undefined, {
      fields: result.fields,
      files: without(result.files, ""),
    });
  }

  closeShapes = () => this.show({ shapeMenu: false });

  editText = (editing: EditorState["editing"]) => this.show({ editing });

  /** Sets attributes on layers by id, as one undoable edit; edits with the same `merge` key
   * straight after one another (typing in one field) are one step. */
  change = (changes: Record<string, Partial<Layer>>, { merge }: { merge?: string } = {}) =>
    this.changeEach(
      (layer) => (changes[layer.id] ? ({ ...layer, ...changes[layer.id] } as Layer) : layer),
      merge,
    );

  /** Moves the selection; presses soon after one another are one step. */
  nudge = (dx: number, dy: number) => {
    const { layers, selection } = this.state;
    this.change(moved(unlocked(layers, selection), dx, dy), {
      merge: `nudge.${selection.join()}`,
    });
  };

  setLocked = (ids: string[], locked: boolean) =>
    this.changeEach((layer) => {
      if (!ids.includes(layer.id)) return layer;
      const rest = without(layer, "locked");
      return (locked ? { ...rest, locked } : rest) as Layer;
    });

  setVisible = (ids: string[], visible: boolean) =>
    this.changeEach((layer) => {
      if (!ids.includes(layer.id)) return layer;
      const rest = without(layer, "visible");
      return (visible ? rest : { ...rest, visible: false }) as Layer;
    });

  setValue = (id: string, name: string, value: Value, { merge }: { merge?: string } = {}) =>
    this.changeEach((layer) => {
      if (layer.id !== id || layer.type !== "component") return layer;
      const values = without(layer.values ?? {}, name);
      return { ...layer, values: value === undefined ? values : { ...values, [name]: value } };
    }, merge);

  add = (layers: Layer[], { edit = false }: { edit?: boolean } = {}) => {
    this.commit(
      [...this.state.layers, ...layers],
      layers.map((l) => l.id),
    );
    this.setTool("select");
    if (edit && layers[0]) this.editText({ id: layers[0].id });
  };

  detach = (id: string, component: Component, context: Context) => {
    const before = new Set(this.state.layers.map((l) => l.id));
    const layers = detach(this.state.layers, id, component, context, this.newId);
    this.commit(
      layers,
      layers.filter((l) => !before.has(l.id)).map((l) => l.id),
    );
  };

  reorder = (direction: "front" | "back" | "forward" | "backward") => {
    this.commit(reorder(this.state.layers, this.state.selection, direction));
  };

  removeLayers = (ids: string[]) => {
    const gone = new Set(unlocked(this.state.layers, ids).map(({ id }) => id));
    this.commit(
      this.state.layers.filter((l) => !gone.has(l.id)),
      this.state.selection.filter((id) => !gone.has(id)),
    );
  };

  remove = () => this.removeLayers(this.state.selection);

  copy = () => this.clipboard.copy(this.selected(), this.image);

  paste = () => {
    const copies = this.clipboard.paste(this.image, this.newId);
    if (copies.length === 0) return;
    this.commit(
      [...this.state.layers, ...copies],
      copies.map((c) => c.id),
    );
  };

  /** Copies of the selection, just above its top layer. */
  duplicate = () => {
    const picked = this.selected();
    if (picked.length === 0) return;
    const copies = paste(picked, this.newId);
    const ids = new Set(this.state.selection);
    const top = this.state.layers.reduce((last, l, i) => (ids.has(l.id) ? i : last), -1);
    const layers = [...this.state.layers];
    layers.splice(top + 1, 0, ...copies);
    this.commit(
      layers,
      copies.map((c) => c.id),
    );
  };

  group = () => {
    this.commit(group(this.state.layers, this.state.selection, this.newId));
  };

  ungroup = () => {
    this.commit(ungroup(this.state.layers, this.state.selection));
  };

  undo = () => this.travel(this.past, this.future);

  redo = () => this.travel(this.future, this.past);

  flush = () => this.loop.flush();

  /** Whether an edit would be lost if the editor went now. */
  get unsaved(): boolean {
    return this.renaming !== null || this.state.status.kind !== "saved";
  }

  /** The history to open this image with again, or none when its last edits weren't saved. */
  get history(): KeptHistory | null {
    if (this.unsaved) return null;
    return {
      version: this.saved.version,
      document: this.document(),
      past: this.past,
      future: this.future,
    };
  }

  /** Saves, then answers whether the editor may go. Edits that can't be saved hold it once, so
   * the reason is read; asked again about the same edits, it gives them up. */
  leave = (): Promise<boolean> => {
    this.leaving ??= this.saveToLeave().finally(() => {
      this.leaving = null;
    });
    return this.leaving;
  };

  private async saveToLeave(): Promise<boolean> {
    const renamed = await (this.renaming ?? Promise.resolve()).then(
      () => true,
      () => false,
    );
    const written = !this.conflicted && (await this.loop.flush()).written;
    if (renamed && written) return true;
    if (this.state.told) {
      this.loop.discard();
      return true;
    }
    this.show({ told: true });
    return false;
  }

  /** After a conflict: my document, saved over what is on disk. */
  keepMine = () =>
    this.settle(async () => {
      await this.saved.rebase();
      this.conflicted = false;
      this.loop.edit(this.document());
      await this.loop.flush();
    });

  /** After a conflict: the document as it is on disk, with a new history. */
  takeTheirs = () => this.settle(async () => this.adopt(await this.saved.reload()));

  /** When the saved version can't be read, the conflict and the edits stay, and the notice says
   * why. */
  private async settle(choice: () => Promise<void>) {
    try {
      await choice();
    } catch (error) {
      const message = `${this.conflictMessage()}\nCouldn't load the saved version: ${errorMessage(error)}`;
      this.show({ status: { kind: "conflict", message } });
    }
  }

  private adopt(theirs: EditorDocument) {
    this.loop.discard();
    this.conflicted = false;
    this.savedFields = theirs.fields;
    this.past = [];
    this.future = [];
    const kept = new Set(theirs.layers.map((l) => l.id));
    this.show({
      ...theirs,
      selection: this.state.selection.filter((id) => kept.has(id)),
      status: theirs.component ? SAVED : { kind: "saved", note: "Loaded saved files" },
      told: false,
    });
  }

  private selected(): Layer[] {
    const ids = new Set(this.state.selection);
    return this.state.layers.filter((l) => ids.has(l.id));
  }

  private document(): EditorDocument {
    const { layers, fields, files, component, variableKeys = {} } = this.state;
    return { layers, fields, files, ...(component ? { component, variableKeys } : {}) };
  }

  private changeEach(change: (layer: Layer) => Layer, merge?: string) {
    this.commit(this.state.layers.map(change), this.state.selection, merge);
  }

  private changeFields(change: (fields: Field[]) => Field[], merge?: string) {
    const { layers, selection, fields } = this.state;
    this.commit(layers, selection, merge, { fields: change(fields) });
  }

  private changeComponent(
    change: (component: Component) => Component,
    merge?: string,
    rekey: (keys: Record<string, string>, changed: Component) => Record<string, string> = (keys) =>
      keys,
  ) {
    const { component, variableKeys = {}, selection } = this.state;
    if (!component) return;
    const changed = change(component);
    this.commit(changed.elements, selection, merge && `component.${merge}`, {
      component: changed,
      variableKeys: rekey(variableKeys, changed),
    });
  }

  private commit(
    layers: Layer[],
    selection = this.state.selection,
    merge?: string,
    patch: Partial<EditorDocument> = {},
  ) {
    const accepted = this.state.component
      ? layers.filter((l): l is Element => l.type !== "component")
      : layers;
    const next = { ...this.document(), layers: accepted, ...patch };
    if (next.component) next.component = { ...next.component, elements: accepted as Element[] };
    if (same(next, this.document())) {
      this.select(selection);
      return;
    }
    const now = Date.now();
    const last = this.merging;
    const soon = last !== null && last.key === merge && now - last.at < JOIN_MS;
    this.merging = merge === undefined ? null : { key: merge, at: now };
    if (!soon || this.past.length === 0) this.past.push(this.document());
    this.future = [];
    this.show({ ...next, selection, told: false });
    this.save();
  }

  private travel(from: EditorDocument[], to: EditorDocument[]) {
    this.merging = null;
    const document = from.pop();
    if (document === undefined) return;
    to.push(this.document());
    const kept = new Set(document.layers.map((l) => l.id));
    const selection = this.state.selection.filter((id) => kept.has(id));
    this.show({ ...document, selection, told: false });
    this.save();
  }

  private save() {
    if (this.conflicted) return;
    this.show({ status: PENDING });
    this.loop.edit(this.document());
  }

  private async send(document: EditorDocument) {
    this.show({ status: { kind: "saving" } });
    await this.saved.save(document);
    this.savedFields = document.fields;
    const settled = this.loop.held === null && !this.loop.armed;
    this.show({ status: settled ? SAVED : PENDING, told: false });
    return WRITTEN;
  }

  private failed(error: unknown): string {
    const message = errorMessage(error);
    if (error instanceof ApiError && error.status === 412) {
      this.conflicted = true;
      this.loop.discard();
      this.show({
        status: { kind: "conflict", message: this.conflictMessage() },
      });
    } else {
      this.show({ status: { kind: "error", message } });
    }
    return message;
  }

  private conflictMessage(): string {
    return this.state.component ? COMPONENT_CONFLICT : IMAGE_CONFLICT;
  }

  private steps() {
    return { canUndo: this.past.length > 0, canRedo: this.future.length > 0 };
  }

  private show(next: Partial<EditorState>) {
    this.state = { ...this.state, ...next, ...this.steps() };
    this.listeners.notify();
  }
}
