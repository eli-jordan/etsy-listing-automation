import { ApiError } from "../../api/client";
import type { LayerFile } from "../../api/layers";
import type { SaveStatus } from "../../components/ui/SaveState";
import { type Clock, WRITTEN, WriteLoop } from "../../hooks/writeLoop";
import { Listeners } from "../../hooks/listeners";
import { uid } from "../core/model";
import { detach, group, paste, reorder, ungroup, withGroups } from "../core/ops";
import type { Component, Context, Layer, Value } from "../core/types";

/** Where an image's layer file is read from and saved to. */
export interface LayerTransport {
  /** Refused with a `412` when the file changed since `version`. */
  save(layers: Layer[], version: string): Promise<LayerFile>;
  load(): Promise<LayerFile>;
}

/** The dock's tools (interactions.md, *Canvas*): V, T, I, S, R, L. */
export type Tool = "select" | "text" | "image" | "sticker" | "shape" | "component";

export interface EditorState {
  /** Bottom first, as the file stores them. */
  layers: Layer[];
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
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const without = <T extends object>(object: T, key: string): T =>
  Object.fromEntries(Object.entries(object).filter(([k]) => k !== key)) as T;

/**
 * One open image editor: its layers, the selection, undo and redo while it is open, and the
 * autosave (interactions.md, *Saving*). Saves go through the listing editor's write loop, one
 * at a time, each naming the version the last one answered. A stale save (`412`) overwrites
 * nothing: the editor keeps every edit and shows `conflict` until the seller keeps theirs or
 * takes the file's. Undo follows the prototype's store (P5): whole documents on two stacks.
 */
export class LayerEditor {
  private state: EditorState;
  private past: Layer[][] = [];
  private future: Layer[][] = [];
  private clipboard: Layer[] = [];
  /** The field the last edit typed into: the next edit to it joins the same undo step. */
  private merging: string | null = null;
  private version: string;
  private conflicted = false;
  private readonly listeners = new Listeners();
  private readonly loop: WriteLoop<Layer[]>;

  constructor(
    file: LayerFile,
    private readonly transport: LayerTransport,
    clock?: Clock,
    private readonly newId: (prefix?: string) => string = uid,
  ) {
    this.version = file.version;
    this.state = {
      layers: file.layers,
      selection: [],
      tool: "select",
      shape: "rect",
      shapeMenu: false,
      editing: null,
      status: SAVED,
      ...this.history(),
    };
    this.loop = new WriteLoop<Layer[]>({
      send: (layers) => this.send(layers),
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
    this.show({
      tool,
      shapeMenu: tool === "shape",
      editing: null,
      selection: tool === "select" ? this.state.selection : [],
    });
  };

  setShape = (shape: string) => this.show({ shape, shapeMenu: false });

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
    this.conflicted = false;
    this.loop.edit(this.state.layers);
    await this.loop.flush();
  };

  /** After a conflict: the file as it is now, with a new history. */
  takeTheirs = async () => {
    const fresh = await this.transport.load();
    this.loop.discard();
    this.conflicted = false;
    this.version = fresh.version;
    this.past = [];
    this.future = [];
    const kept = new Set(fresh.layers.map((l) => l.id));
    this.show({
      layers: fresh.layers,
      selection: this.state.selection.filter((id) => kept.has(id)),
      status: SAVED,
    });
  };

  private selected(): Layer[] {
    const ids = new Set(this.state.selection);
    return this.state.layers.filter((l) => ids.has(l.id));
  }

  private commit(layers: Layer[], selection = this.state.selection, merge?: string) {
    if (same(layers, this.state.layers)) {
      this.select(selection);
      return;
    }
    const joins = merge !== undefined && merge === this.merging && this.past.length > 0;
    this.merging = merge ?? null;
    if (!joins) this.past.push(this.state.layers);
    this.future = [];
    this.show({ layers, selection });
    this.save();
  }

  private travel(from: Layer[][], to: Layer[][]) {
    this.merging = null;
    const layers = from.pop();
    if (layers === undefined) return;
    to.push(this.state.layers);
    const kept = new Set(layers.map((l) => l.id));
    this.show({ layers, selection: this.state.selection.filter((id) => kept.has(id)) });
    this.save();
  }

  private save() {
    if (this.conflicted) return;
    this.show({ status: PENDING });
    this.loop.edit(this.state.layers);
  }

  private async send(layers: Layer[]) {
    this.show({ status: { kind: "saving" } });
    const saved = await this.transport.save(layers, this.version);
    this.version = saved.version;
    this.show({ status: this.loop.held === null && !this.loop.armed ? SAVED : PENDING });
    return WRITTEN;
  }

  private failed(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof ApiError && error.status === 412) {
      this.conflicted = true;
      this.loop.discard();
      this.show({ status: { kind: "conflict", message: CONFLICT } });
    } else {
      this.show({ status: { kind: "error", message } });
    }
    return message;
  }

  private history() {
    return { canUndo: this.past.length > 0, canRedo: this.future.length > 0 };
  }

  private show(next: Partial<EditorState>) {
    this.state = { ...this.state, ...next, ...this.history() };
    this.listeners.notify();
  }
}
