import { ApiError } from "../../api/client";
import type { LayerFile } from "../../api/layers";
import type { SaveStatus } from "../../components/ui/SaveState";
import { type Clock, WRITTEN, WriteLoop } from "../../hooks/writeLoop";
import { Listeners } from "../../hooks/listeners";
import { KIND_DEFAULTS, KINDS, uid } from "../core/model";
import {
  detach,
  group,
  paste,
  reKindField,
  removeField,
  renameField,
  reorder,
  ungroup,
  withGroups,
  renameVariable,
  removeVariable,
  reKindVariable,
  resizeComponent,
  type Identities,
} from "../core/ops";
import type {
  Component,
  Context,
  Element,
  Field,
  Kind,
  Layer,
  Value,
  Variable,
} from "../core/types";

export interface EditorDocument {
  /** Bottom first, as the file stores them. */
  layers: Layer[];
  fields: Field[];
  files: Record<string, Layer[]>;
  component?: Component;
  /** Which variable each name is, across renames and undo (`ops.followVariables`). */
  variableKeys?: Record<string, string>;
}
interface EditorFile extends LayerFile {
  component?: Component;
}
/** Editing a graphic component's definition; its elements are the layers. */
export interface ComponentEditing {
  initial: Component;
  copies: {
    /** Carries the values every copy holds to these variables; safe to repeat after a failure. */
    follow(variables: Identities): Promise<void>;
    /** The copies already follow these variables. */
    restart(variables: Identities): void;
  };
}
export interface FieldTransport {
  load(): Promise<Pick<EditorDocument, "fields" | "files">>;
  save(fields: Field[], files: Record<string, Layer[]>): Promise<void>;
}

/** Where an image's layer file is read from and saved to. */
export interface LayerTransport {
  /** Refused with a `412` when the file changed since `version`. */
  save(layers: Layer[], version: string, document?: EditorDocument): Promise<LayerFile>;
  load(): Promise<EditorFile>;
  onSaved?: () => void;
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

const PENDING: SaveStatus = { kind: "pending", message: "Unsaved changes" };
const SAVED: SaveStatus = { kind: "saved" };
const CONFLICT =
  "This image's layers changed somewhere else since the editor opened them. Your edits are kept here.";
const FIELD_CONFLICT =
  "The image or listing changed somewhere else. Your pending edits are kept here. Earlier file saves may already be on disk.";
const COMPONENT_CONFLICT = "This component changed somewhere else. Your edits are kept here.";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const ownKeys = (component: Component): Record<string, string> =>
  Object.fromEntries(component.variables.map((v) => [v.name, v.name]));
const startOf = (component: Component) => ({ component, variableKeys: ownKeys(component) });
export const identitiesOf = ({
  component,
  variableKeys = {},
}: Partial<EditorDocument>): Identities =>
  Object.fromEntries(
    (component?.variables ?? []).map((v) => [
      v.name,
      { key: variableKeys[v.name] ?? v.name, kind: v.kind },
    ]),
  );
const without = <T extends object>(object: T, key: string): T =>
  Object.fromEntries(Object.entries(object).filter(([k]) => k !== key)) as T;

/** One image's edits and history; version-checked saves keep local edits after a stale refusal. */
export class LayerEditor {
  private state: EditorState;
  private past: EditorDocument[] = [];
  private future: EditorDocument[] = [];
  private clipboard: Layer[] = [];
  /** The field the last edit typed into: the next edit to it joins the same undo step. */
  private merging: string | null = null;
  private version: string;
  private conflicted = false;
  private renaming: Promise<void> | null = null;
  private leaving: Promise<boolean> | null = null;
  private readonly listeners = new Listeners();
  private readonly loop: WriteLoop<EditorDocument>;
  private savedLayers: Layer[];
  private savedComponent: Component | undefined;
  private savedVariables: Identities;

  constructor(
    file: LayerFile,
    private readonly transport: LayerTransport,
    clock?: Clock,
    private readonly newId: (prefix?: string) => string = uid,
    private readonly fieldEditing?: { initial: Field[]; transport: FieldTransport },
    private readonly componentEditing?: ComponentEditing,
  ) {
    this.version = file.version;
    this.savedLayers = file.layers;
    this.savedComponent = componentEditing?.initial;
    this.savedVariables = componentEditing
      ? identitiesOf({ component: componentEditing.initial })
      : {};
    this.state = {
      layers: file.layers,
      fields: fieldEditing?.initial ?? [],
      files: {},
      ...(componentEditing ? startOf(componentEditing.initial) : {}),
      selection: [],
      tool: "select",
      shape: "rect",
      shapeMenu: false,
      editing: null,
      status: SAVED,
      told: false,
      ...this.history(),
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
    if (this.componentEditing && tool === "component") return;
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
    const taken = new Set(this.state.component?.variables.map((v) => v.name));
    let index = 1;
    while (taken.has(`variable_${index}`)) index++;
    const name = `variable_${index}`;
    const variable: Variable = {
      name,
      label: `${KINDS[kind].label} ${index}`,
      kind,
      default: KIND_DEFAULTS[kind],
    };
    this.changeComponent(
      (c) => ({ ...c, variables: [...c.variables, variable] }),
      undefined,
      (keys) => ({ ...keys, [name]: this.newId("var") }),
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

  setFieldValue = (name: string, value: Value) => {
    this.commit(this.state.layers, this.state.selection, `field.${name}`, {
      fields: this.state.fields.map((field) => (field.name === name ? { ...field, value } : field)),
    });
  };

  addField = (kind: Kind) => {
    let index = 1;
    while (this.state.fields.some((field) => field.name === `field_${index}`)) index++;
    const field: Field = {
      name: `field_${index}`,
      label: `${KINDS[kind].label} ${index}`,
      kind,
      value: KIND_DEFAULTS[kind],
    };
    this.commit(this.state.layers, this.state.selection, undefined, {
      fields: [...this.state.fields, field],
    });
  };

  reKindField = (name: string, kind: Kind) => {
    this.commit(this.state.layers, this.state.selection, undefined, {
      fields: reKindField(this.state.fields, name, kind),
    });
  };

  removeField = (name: string) => {
    this.commit(this.state.layers, this.state.selection, undefined, {
      fields: removeField(this.state.fields, name),
    });
  };

  renameField = (name: string, label: string): Promise<void> => {
    const renaming = this.renameEverywhere(name, label).finally(() => {
      if (this.renaming === renaming) this.renaming = null;
    });
    this.renaming = renaming;
    return renaming;
  };

  private async renameEverywhere(name: string, label: string) {
    if (!this.fieldEditing || !label.trim()) return;
    const settled = await this.flush();
    if (!settled.written) throw new Error(settled.message);
    const fresh = await this.fieldEditing.transport.load();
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

  /** Sets attributes on layers by id, as one undoable edit; edits with the same `merge` key in a
   * row (typing in one field) are one step, as the prototype's store merges them (P5). */
  change = (changes: Record<string, Partial<Layer>>, { merge }: { merge?: string } = {}) => {
    this.commit(
      this.state.layers.map((layer) =>
        changes[layer.id] ? ({ ...layer, ...changes[layer.id] } as Layer) : layer,
      ),
      this.state.selection,
      merge,
    );
  };

  setVisible = (ids: string[], visible: boolean) => {
    const picked = new Set(ids);
    this.commit(
      this.state.layers.map((layer) => {
        if (!picked.has(layer.id)) return layer;
        const rest = without(layer, "visible");
        return (visible ? rest : { ...rest, visible: false }) as Layer;
      }),
    );
  };

  setValue = (id: string, name: string, value: Value, { merge }: { merge?: string } = {}) => {
    this.commit(
      this.state.layers.map((layer) => {
        if (layer.id !== id || layer.type !== "component") return layer;
        const values = without(layer.values ?? {}, name);
        return { ...layer, values: value === undefined ? values : { ...values, [name]: value } };
      }),
      this.state.selection,
      merge,
    );
  };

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
    const gone = new Set(ids);
    this.commit(
      this.state.layers.filter((l) => !gone.has(l.id)),
      this.state.selection.filter((id) => !gone.has(id)),
    );
  };

  remove = () => {
    const gone = new Set(this.state.selection);
    if (gone.size === 0) return;
    this.commit(
      this.state.layers.filter((l) => !gone.has(l.id)),
      [],
    );
  };

  copy = () => {
    this.clipboard = this.selected();
  };

  paste = () => {
    if (this.clipboard.length === 0) return;
    const copies = paste(this.clipboard, this.newId);
    this.clipboard = copies;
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

  /** After a conflict: my layers, saved over the file's new version. */
  keepMine = () =>
    this.reload(async (fresh) => {
      if (this.fieldEditing) await this.fieldEditing.transport.load();
      this.version = fresh.version;
      this.savedLayers = fresh.layers;
      this.savedComponent = fresh.component;
      this.conflicted = false;
      this.loop.edit(this.document());
      await this.loop.flush();
    });

  /** After a conflict: the file as it is now, with a new history. */
  takeTheirs = () => this.reload((fresh) => this.adopt(fresh));

  /** Settles a conflict from the saved version. When that can't be read, the conflict and the
   * edits stay, and the notice says why. */
  private async reload(settle: (fresh: EditorFile) => Promise<void>) {
    try {
      await settle(await this.transport.load());
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      const message = `${this.conflictMessage()}\nCouldn't load the saved version: ${why}`;
      this.show({ status: { kind: "conflict", message } });
    }
  }

  private async adopt(fresh: EditorFile) {
    await this.componentEditing?.copies.follow(this.savedVariables);
    const listing = this.fieldEditing ? await this.fieldEditing.transport.load() : {};
    this.loop.discard();
    this.conflicted = false;
    this.version = fresh.version;
    this.savedLayers = fresh.layers;
    this.savedComponent = fresh.component;
    this.savedVariables = identitiesOf(fresh);
    this.componentEditing?.copies.restart(this.savedVariables);
    this.past = [];
    this.future = [];
    const kept = new Set(fresh.layers.map((l) => l.id));
    this.show({
      layers: fresh.layers,
      ...(fresh.component ? startOf(fresh.component) : {}),
      ...listing,
      selection: this.state.selection.filter((id) => kept.has(id)),
      status: this.fieldEditing ? { kind: "saved", note: "Loaded saved files" } : SAVED,
      told: false,
    });
  }

  private selected(): Layer[] {
    const ids = new Set(this.state.selection);
    return this.state.layers.filter((l) => ids.has(l.id));
  }

  private document(): EditorDocument {
    const { layers, fields, files, component, variableKeys } = this.state;
    return {
      layers,
      fields,
      files,
      ...(component && variableKeys ? { component, variableKeys } : {}),
    };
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
    const accepted = this.componentEditing
      ? layers.filter((l): l is Element => l.type !== "component")
      : layers;
    const next = { ...this.document(), layers: accepted, ...patch };
    if (next.component) next.component = { ...next.component, elements: accepted as Element[] };
    if (same(next, this.document())) {
      this.select(selection);
      return;
    }
    const joins = merge !== undefined && merge === this.merging && this.past.length > 0;
    this.merging = merge ?? null;
    if (!joins) this.past.push(this.document());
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
    const { layers, fields, files, component } = document;
    const variables = identitiesOf(document);
    this.show({ status: { kind: "saving" } });
    // An earlier save may have stored the component and then failed on a copy.
    await this.componentEditing?.copies.follow(this.savedVariables);
    if (!same(layers, this.savedLayers) || !same(component, this.savedComponent)) {
      const saved = await this.transport.save(layers, this.version, document);
      this.version = saved.version;
      this.savedLayers = layers;
      this.savedComponent = component;
      this.savedVariables = variables;
    }
    await this.componentEditing?.copies.follow(variables);
    await this.fieldEditing?.transport.save(fields, files);
    this.transport.onSaved?.();
    const settled = this.loop.held === null && !this.loop.armed;
    this.show({ status: settled ? SAVED : PENDING, told: false });
    return WRITTEN;
  }

  private failed(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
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
    if (this.componentEditing) return COMPONENT_CONFLICT;
    return this.fieldEditing ? FIELD_CONFLICT : CONFLICT;
  }

  private history() {
    return { canUndo: this.past.length > 0, canRedo: this.future.length > 0 };
  }

  private show(next: Partial<EditorState>) {
    this.state = { ...this.state, ...next, ...this.history() };
    this.listeners.notify();
  }
}
