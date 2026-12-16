import { getLayers, saveLayers, type LayerFile } from "../../api/layers";
import { getListing, patchListing } from "../../api/listings";
import type { Field, Layer } from "../../layers/core/types";
import type { EditorDocument, SavedDocument } from "../../layers/editor/savedDocument";
import { queryClient } from "../../shell/query";
import type { ListingDetail } from "../../types";
import { layersKey } from "./entryLayers";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** One image's layers and its listing's fields. Layer files are written before the fields, so a
 * refused file leaves the fields as they were. */
export class ImageDocument implements SavedDocument {
  readonly opened: EditorDocument;
  private readonly others: Record<string, LayerFile> = {};
  private fields: Field[];

  constructor(
    private readonly listing: string,
    private readonly entry: string,
    private file: LayerFile,
    fields: Field[],
    /** The layers or fields on disk changed, or were read again. */
    private readonly onSaved: () => void = () => {},
  ) {
    this.fields = fields;
    this.opened = { layers: file.layers, fields, files: {} };
  }

  get version() {
    return this.file.version;
  }

  async save({ layers, files, fields }: EditorDocument) {
    this.file = await this.write(this.entry, this.file, layers);
    for (const [entry, rewritten] of Object.entries(files)) {
      const read = this.others[entry];
      if (!read) throw new Error(`Image ${entry} was changed without being read.`);
      this.others[entry] = await this.write(entry, read, rewritten);
    }
    await this.saveFields(fields);
    this.onSaved();
  }

  async rebase() {
    await this.read();
  }

  async reload() {
    const document = await this.read();
    this.onSaved();
    return document;
  }

  async readListing() {
    const detail = await getListing(this.listing);
    const entries = detail.media.flatMap((entry) =>
      typeof entry !== "string" && entry.id && entry.id !== this.entry && entry.layers
        ? [entry.id]
        : [],
    );
    const files = await Promise.all(
      entries.map(async (entry) => [entry, await this.readFile(entry)] as const),
    );
    Object.assign(this.others, Object.fromEntries(files));
    this.fields = fieldsOf(detail);
    return {
      fields: this.fields,
      files: Object.fromEntries(files.map(([entry, { layers }]) => [entry, layers])),
    };
  }

  private async read(): Promise<EditorDocument> {
    const file = await this.readFile(this.entry);
    const listing = await this.readListing();
    this.file = file;
    return { layers: file.layers, ...listing };
  }

  private async readFile(entry: string): Promise<LayerFile> {
    return this.cached(entry, await getLayers(this.listing, entry));
  }

  private async write(entry: string, read: LayerFile, layers: Layer[]): Promise<LayerFile> {
    if (same(read.layers, layers)) return read;
    const { version } = this.cached(
      entry,
      await saveLayers(this.listing, entry, layers, read.version),
    );
    return { layers, version };
  }

  private cached(entry: string, file: LayerFile): LayerFile {
    queryClient.setQueryData(layersKey(this.listing, entry), file);
    return file;
  }

  private async saveFields(fields: Field[]) {
    if (same(this.fields, fields)) return;
    const fresh = await patchListing(this.listing, {
      fields: Object.fromEntries(fields.map(({ name, ...field }) => [name, field])),
    });
    const refusal = Object.values(fresh.field_errors)[0];
    if (refusal) throw new Error(refusal);
    this.fields = fieldsOf(fresh);
  }
}

function fieldsOf(detail: ListingDetail): Field[] {
  return Object.entries(detail.fields).map(([name, field]) => ({
    name,
    ...field,
    value: field.value,
  }));
}
