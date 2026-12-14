import { getLayers, saveLayers, type LayerFile } from "../../api/layers";
import { getListing, patchListing } from "../../api/listings";
import type { Field } from "../../layers/core/types";
import type { FieldTransport } from "../../layers/editor/store";
import { queryClient } from "../../shell/query";
import type { ListingDetail } from "../../types";
import { layersKey } from "./entryLayers";

export function imageFields(
  listing: string,
  current: string,
  initial: Field[],
  adopt: (patch: Record<string, unknown>) => void,
): FieldTransport {
  const versions: Record<string, LayerFile> = {};
  let stored = initial;
  const accept = (detail: ListingDetail) => {
    stored = fieldsOf(detail);
    adopt({
      fields: detail.fields,
      media: detail.media,
      issues: detail.issues,
      modified_at: detail.modified_at,
    });
  };
  return {
    load: async () => {
      const detail = await getListing(listing);
      const entries = detail.media.flatMap((entry) =>
        typeof entry !== "string" && entry.id && entry.id !== current && entry.layers
          ? [entry.id]
          : [],
      );
      const files = await Promise.all(
        entries.map(async (entry) => {
          const file = await getLayers(listing, entry);
          versions[entry] = file;
          queryClient.setQueryData(layersKey(listing, entry), file);
          return [entry, file.layers] as const;
        }),
      );
      accept(detail);
      return { files: Object.fromEntries(files), fields: stored };
    },
    save: async (fields, files) => {
      for (const [entry, layers] of Object.entries(files)) {
        const previous = versions[entry];
        if (!previous || JSON.stringify(previous.layers) === JSON.stringify(layers)) continue;
        const saved = await saveLayers(listing, entry, layers, previous.version);
        versions[entry] = saved;
        queryClient.setQueryData(layersKey(listing, entry), saved);
      }
      if (JSON.stringify(stored) === JSON.stringify(fields)) return;
      const fresh = await patchListing(listing, {
        fields: Object.fromEntries(fields.map(({ name, ...field }) => [name, field])),
      });
      const refusal = Object.values(fresh.field_errors)[0];
      if (refusal) throw new Error(refusal);
      accept(fresh);
    },
  };
}

function fieldsOf(detail: ListingDetail): Field[] {
  return Object.entries(detail.fields).map(([name, field]) => ({
    name,
    ...field,
    value: field.value,
  }));
}
