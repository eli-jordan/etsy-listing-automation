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
} from "../core/ops";
import type { Component, Context, Element, Field, Kind, Layer, Value } from "../core/types";

export interface EditorDocument {
  /** Bottom first, as the file stores them. */
  layers: Layer[];
  fields: Field[];
  files: Record<string, Layer[]>;
  component?: Component;
}
interface EditorFile extends LayerFile {
  component?: Component;
}
export interface ComponentEditing {
  initial: Component;
  loadFiles(): Promise<Record<string, Layer[]>>;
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
  private readonly listeners = new Listeners();
  private readonly loop: WriteLoop<EditorDocument>;
  private savedLayers: Layer[];
  private savedComponent: Component | undefined;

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
    this.state = {
      layers: file.layers,
      fields: fieldEditing?.initial ?? [],
      files: {},
      ...(componentEditing ? { component: componentEditing.initial } : {}),
      selection: [],
      tool: "select",
      shape: "rect",
      shapeMenu: false,
      editing: null,
      status: SAVED,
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

  changeComponent = (component: Component, merge?: string, files = this.state.files) => {
    this.commit(component.elements, this.state.selection, merge, { component, files });
  };

  renameComponent = (name: string) => {
    if (this.state.component)
      this.changeComponent({ ...this.state.component, name }, "component.name");
  };

  resizeComponent = (width: number, height: number) => {
    if (this.state.component)
      this.changeComponent(resizeComponent(this.state.component, width, height));
  };

  addVariable = (kind: Kind) => {
    const component = this.state.component;
    if (!component) return;
    let index = 1;
    while (component.variables.some((v) => v.name === `variable_${index}`)) index++;
    this.changeComponent({
      ...component,
      variables: [
        ...component.variables,
        {
          name: `variable_${index}`,
          label: `${KINDS[kind].label} ${index}`,
          kind,
          default: KIND_DEFAULTS[kind],
        },
      ],
    });
  };

  setVariableDefault = (name: string, value: Value) => {
    const component = this.state.component;
    if (component)
      this.changeComponent(
        {
          ...component,
          variables: component.variables.map((v) =>
            v.name === name ? { ...v, default: value } : v,
          ),
        },
        `variable.${name}`,
      );
  };

  renameVariable = async (name: string, label: string) => {
    if (!this.componentEditing || !label.trim()) return;
    const settled = await this.flush();
    if (!settled.written) throw new Error(settled.message);
    const files = await this.componentEditing.loadFiles();
    this.show({ files });
    const component = this.state.component;
    if (!component) return;
    const result = renameVariable(component, name, label.trim(), files);
    this.changeComponent(result.component, undefined, result.files);
  };

  reKindVariable = (name: string, kind: Kind) => {
    if (this.state.component)
      this.changeComponent(reKindVariable(this.state.component, name, kind));
  };

  removeVariable = (name: string) => {
    if (this.state.component) this.changeComponent(removeVariable(this.state.component, name));
  };

  moveVariable = (name: string, direction: number) => {
    const component = this.state.component;
    if (!component) return;
    const variables = [...component.variables];
    const index = variables.findIndex((v) => v.name === name);
    const other = index + direction;
    if (index < 0 || other < 0 || other >= variables.length) return;
    const current = variables[index];
    const neighbour = variables[other];
    if (!current || !neighbour) return;
    [variables[index], variables[other]] = [neighbour, current];
    this.changeComponent({ ...component, variables });
  };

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

  renameField = async (name: string, label: string) => {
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
  };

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

  /** After a conflict: my layers, saved over the file's new version. */
  keepMine = async () => {
    const fresh = await this.transport.load();
    this.version = fresh.version;
    this.savedLayers = fresh.layers;
    this.savedComponent = fresh.component;
    this.conflicted = false;
    if (this.fieldEditing) await this.fieldEditing.transport.load();
    this.loop.edit(this.document());
    await this.loop.flush();
  };

  /** After a conflict: the file as it is now, with a new history. */
  takeTheirs = async () => {
    const fresh = await this.transport.load();
    this.loop.discard();
    this.conflicted = false;
    this.version = fresh.version;
    this.savedLayers = fresh.layers;
    this.savedComponent = fresh.component;
    this.past = [];
    this.future = [];
    const kept = new Set(fresh.layers.map((l) => l.id));
    this.show({
      layers: fresh.layers,
      ...(fresh.component ? { component: fresh.component } : {}),
      ...(this.fieldEditing ? await this.fieldEditing.transport.load() : {}),
      selection: this.state.selection.filter((id) => kept.has(id)),
      status: this.fieldEditing ? { kind: "saved", note: "Loaded saved files" } : SAVED,
    });
  };

  private selected(): Layer[] {
    const ids = new Set(this.state.selection);
    return this.state.layers.filter((l) => ids.has(l.id));
  }

  private document(): EditorDocument {
    const { layers, fields, files, component } = this.state;
    return { layers, fields, files, ...(component ? { component } : {}) };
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
    this.show({ ...next, selection });
    this.save();
  }

  private travel(from: EditorDocument[], to: EditorDocument[]) {
    this.merging = null;
    const document = from.pop();
    if (document === undefined) return;
    to.push(this.document());
    const kept = new Set(document.layers.map((l) => l.id));
    this.show({ ...document, selection: this.state.selection.filter((id) => kept.has(id)) });
    this.save();
  }

  private save() {
    if (this.conflicted) return;
    this.show({ status: PENDING });
    this.loop.edit(this.document());
  }

  private async send(document: EditorDocument) {
    const { layers, fields, files, component } = document;
    this.show({ status: { kind: "saving" } });
    if (
      !same(layers, this.savedLayers) ||
      !same(component, this.savedComponent) ||
      (component && Object.keys(files).length > 0)
    ) {
      const saved = await this.transport.save(layers, this.version, document);
      this.version = saved.version;
      this.savedLayers = layers;
      this.savedComponent = component;
    }
    await this.fieldEditing?.transport.save(fields, files);
    this.transport.onSaved?.();
    this.show({ status: this.loop.held === null && !this.loop.armed ? SAVED : PENDING });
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
