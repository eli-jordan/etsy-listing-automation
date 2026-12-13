import { ApiError } from "../../api/client";
import type { LayerFile } from "../../api/layers";
import type { SaveStatus } from "../../components/ui/SaveState";
import { type Clock, WRITTEN, WriteLoop } from "../../hooks/writeLoop";
import { uid } from "../core/model";
import { group, paste, ungroup, withGroups } from "../core/ops";
import type { Layer } from "../core/types";

/** Where an image's layer file is read from and saved to. */
export interface LayerTransport {
  /** Refused with a `412` when the file changed since `version`. */
  save(layers: Layer[], version: string): Promise<LayerFile>;
  load(): Promise<LayerFile>;
}

export interface EditorState {
  /** Bottom first, as the file stores them. */
  layers: Layer[];
  selection: string[];
  status: SaveStatus;
  canUndo: boolean;
  canRedo: boolean;
}

const PENDING: SaveStatus = { kind: "pending", message: "Unsaved changes" };
const SAVED: SaveStatus = { kind: "saved" };
const CONFLICT =
  "This image's layers changed somewhere else since the editor opened them. Your edits are kept here.";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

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
  private version: string;
  private conflicted = false;
  private listeners = new Set<() => void>();
  private readonly loop: WriteLoop<Layer[]>;

  constructor(
    file: LayerFile,
    private readonly transport: LayerTransport,
    clock?: Clock,
    private readonly newId: (prefix?: string) => string = uid,
  ) {
    this.version = file.version;
    this.state = { layers: file.layers, selection: [], status: SAVED, ...this.history() };
    this.loop = new WriteLoop<Layer[]>({
      send: (layers) => this.send(layers),
      merge: (_older, newer) => newer,
      failed: (error) => this.failed(error),
      ...(clock ? { clock } : {}),
    });
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  snapshot = () => this.state;

  select = (ids: string[], { group: whole = false }: { group?: boolean } = {}) => {
    const selection = whole ? withGroups(ids, this.state.layers) : ids;
    if (!same(selection, this.state.selection)) this.show({ selection });
  };

  /** Sets attributes on layers by id, as one undoable edit. */
  change = (changes: Record<string, Partial<Layer>>) => {
    this.commit(
      this.state.layers.map((layer) =>
        changes[layer.id] ? ({ ...layer, ...changes[layer.id] } as Layer) : layer,
      ),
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

  private commit(layers: Layer[], selection = this.state.selection) {
    if (same(layers, this.state.layers)) {
      this.select(selection);
      return;
    }
    this.past.push(this.state.layers);
    this.future = [];
    this.show({ layers, selection });
    this.save();
  }

  private travel(from: Layer[][], to: Layer[][]) {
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
    for (const listener of this.listeners) listener();
  }
}
