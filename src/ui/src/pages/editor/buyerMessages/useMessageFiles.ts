import { useEffect, useState, useSyncExternalStore } from "react";
import {
  createMessageFile,
  type MessageFamily,
  type MessageFile,
  saveMessageFile,
} from "../../../api/messageFiles";
import { ApiError } from "../../../api/client";
import type { SaveStatus } from "../../../components/ui/SaveState";
import { WRITTEN, WriteLoop } from "../../../hooks/writeLoop";
import { without } from "./model";

type Texts = Record<string, string>;
type Kind = Parameters<typeof createMessageFile>[1];

interface View {
  files: Record<string, MessageFile>;
  drafts: Texts;
  status: SaveStatus;
}

const UNSAVED: SaveStatus = { kind: "pending", message: "Saves when you leave the text" };
const SAVING: SaveStatus = { kind: "saving" };
const SAVED: SaveStatus = { kind: "saved" };

function failure(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Outside React, so a write that answers late reads the files as they are now. */
class MessageFileWrites {
  private view: View = { files: {}, drafts: {}, status: { kind: "idle" } };
  private listeners = new Set<() => void>();
  private readonly loop = new WriteLoop<Texts>({
    send: (texts) => this.send(texts),
    merge: (older, newer) => ({ ...older, ...newer }),
    failed: (error) => this.failed(error),
    // Never on a timer: a text saves when the seller leaves it.
    due: () => {},
  });
  private listing: string | undefined = undefined;
  private onStale: () => void = () => {};

  constructor(private readonly family: MessageFamily) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  snapshot = () => this.view;

  connect(listing: string | undefined, onStale: () => void) {
    this.listing = listing;
    this.onStale = onStale;
  }

  replace = (read: readonly MessageFile[]) => {
    this.loop.discard();
    this.show({ files: Object.fromEntries(read.map((f) => [f.ref, f])), drafts: {} });
  };

  setStatus = (status: SaveStatus) => this.show({ status });

  edit = (ref: string, text: string) =>
    this.show({ drafts: { ...this.view.drafts, [ref]: text }, status: UNSAVED });

  commit = (ref: string, text: string, fallback: string) => {
    if (text === (this.view.files[ref]?.body ?? fallback)) return;
    this.loop.edit({ [ref]: text });
    void this.loop.flush();
  };

  create = async (kind: Kind, body: string): Promise<MessageFile | null> => {
    let made: MessageFile | null = null;
    this.show({ status: SAVING });
    const settled = await this.loop.afterWrite(async () => {
      made = await createMessageFile(this.family, kind, body, this.listing);
      this.adopt(made);
    });
    if (settled.written) this.show({ status: SAVED });
    return made;
  };

  private async send(texts: Texts) {
    this.show({ status: SAVING });
    for (const [ref, body] of Object.entries(texts)) {
      const file = this.view.files[ref] ?? { ref, revision: "absent" };
      this.adopt(await saveMessageFile(this.family, file, body, this.listing));
    }
    this.show({ status: SAVED });
    return WRITTEN;
  }

  private failed(error: unknown): string {
    const message = failure(error);
    this.show({ status: { kind: "error", message } });
    // A 412: the file changed on disk and nothing was written.
    if (error instanceof ApiError && error.status === 412) {
      this.loop.discard();
      this.onStale();
    }
    return message;
  }

  /** `file` as written; an edit made while it was out stays on show. */
  private adopt(file: MessageFile) {
    const { drafts } = this.view;
    this.show({
      files: { ...this.view.files, [file.ref]: file },
      drafts: drafts[file.ref] === file.body ? without(drafts, file.ref) : drafts,
    });
  }

  private show(next: Partial<View>) {
    this.view = { ...this.view, ...next };
    for (const listener of this.listeners) listener();
  }
}

/**
 * A family's message files, the seller's unsaved edits to them, and their saves. A text saves
 * when the seller leaves it, through the autosave's write loop: one write at a time, each over
 * the revision last read, and a failed edit held to go with the next. A stale write overwrites
 * nothing and calls `onStale` to read the files again. `listing` names the custom listing whose
 * buyer messages these are.
 */
export function useMessageFiles(family: MessageFamily, onStale: () => void, listing?: string) {
  const [writes] = useState(() => new MessageFileWrites(family));
  const { files, drafts, status } = useSyncExternalStore(writes.subscribe, writes.snapshot);
  useEffect(() => writes.connect(listing, onStale), [writes, listing, onStale]);

  /** What `ref` reads now: its unsaved edit, else its body, else `fallback`. */
  const textOf = (ref: string, fallback = "") => drafts[ref] ?? files[ref]?.body ?? fallback;

  return {
    files,
    status,
    textOf,
    setStatus: writes.setStatus,
    replace: writes.replace,
    edit: writes.edit,
    /** Writes `text` to `ref` unless it already reads that (`fallback` while unwritten). */
    commit: (ref: string, text = textOf(ref), fallback = "") => writes.commit(ref, text, fallback),
    /** A new common-copy file for `kind` holding `body`, once every held edit is written. */
    create: writes.create,
  };
}

export type MessageFiles = ReturnType<typeof useMessageFiles>;
