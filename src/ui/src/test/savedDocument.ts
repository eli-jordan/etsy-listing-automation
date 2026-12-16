import type { EditorDocument, SavedDocument } from "../layers/editor/savedDocument";

/** A saved document held in memory, for an editor whose saving a test isn't about; `over`
 * replaces the parts it is about. */
export function savedDocument(
  opened: Partial<EditorDocument> = {},
  over: Partial<SavedDocument> = {},
): SavedDocument {
  let disk: EditorDocument = { layers: [], fields: [], files: {}, ...opened };
  return {
    opened: disk,
    version: "1",
    save: async (document) => {
      disk = document;
    },
    rebase: async () => {},
    reload: async () => disk,
    readListing: async () => ({ fields: disk.fields, files: disk.files }),
    ...over,
  };
}
