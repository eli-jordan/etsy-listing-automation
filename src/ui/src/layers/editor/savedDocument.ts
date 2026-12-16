import type { Component, Field, Layer } from "../core/types";

export interface EditorDocument {
  /** Bottom first, as the file stores them. */
  layers: Layer[];
  /** The listing's fields; none for a graphic component. */
  fields: Field[];
  /** The listing's other layered images that a field rename rewrote, by entry id. */
  files: Record<string, Layer[]>;
  /** The graphic component being edited; its elements are the layers. */
  component?: Component;
  /** Which variable each name is, across renames and undo (`ops.followVariables`). A name left
   * out is its own key. */
  variableKeys?: Record<string, string>;
}

/** What an editor's document is saved to: an image, or a graphic component. It holds the versions
 * of everything it read, so a save can only replace what was read. */
export interface SavedDocument {
  readonly opened: EditorDocument;
  /** The version of the file the layers are in, as last read or saved. */
  readonly version: string;
  /** Writes what differs from disk. A `412` means something changed there since it was read. After
   * a failure the writes already made stay, and the next save goes on from them. */
  save(document: EditorDocument): Promise<void>;
  /** Accepts the changes a refused save met, so the next save replaces them. */
  rebase(): Promise<void>;
  /** The document as it is on disk. */
  reload(): Promise<EditorDocument>;
  /** The listing's fields and other layered images as they are on disk, for a rename to rewrite. */
  readListing(): Promise<Pick<EditorDocument, "fields" | "files">>;
}
