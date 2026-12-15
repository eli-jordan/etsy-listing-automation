import { useQueries } from "@tanstack/react-query";
import { getLayers, type LayerFile } from "../../api/layers";
import type { Issue, MediaEntry } from "../../types";
import { queryClient } from "../../shell/query";
import { useRenderVersion } from "../../layers/editor/assetVersion";

/** Where an image's layer file is cached: the Images tab's tiles read it for their badge and
 * picture URL, and the image editor writes each save it answers back here. */
export const layersKey = (listing: string, entry: string) => ["layers", listing, entry] as const;

/** A tile's Edit button, which has the focus again once its image's editor closes. */
export const editButtonId = (entry: string) => `edit-${entry}`;

export interface EntryLayers {
  count: number;
  version: string;
}

/** The layer count and version of each gallery entry with layers, by entry id. */
export function useEntryLayers(
  listing: string,
  media: readonly MediaEntry[],
): Record<string, EntryLayers> {
  const renderVersion = useRenderVersion();
  const layered = media.flatMap((entry) =>
    typeof entry !== "string" && entry.id !== undefined && typeof entry.layers === "string"
      ? [entry.id]
      : [],
  );
  const reads = useQueries(
    {
      queries: layered.map((entry) => ({
        queryKey: layersKey(listing, entry),
        queryFn: () => getLayers(listing, entry),
        enabled: listing !== "",
      })),
    },
    queryClient,
  );
  return Object.fromEntries(
    layered.flatMap((entry, i) => {
      const file: LayerFile | undefined = reads[i]?.data;
      return file
        ? [
            [
              entry,
              {
                count: file.layers.length,
                version: renderVersion ? `${renderVersion}.${file.version}` : file.version,
              },
            ],
          ]
        : [];
    }),
  );
}

/** The gallery positions (from 1) an issue names, as validation words them: "Image 3: …". */
export function imagesWithIssues(issues: readonly Issue[]): Set<number> {
  return new Set(
    issues.flatMap((issue) => {
      const found = /^Image (\d+):/.exec(issue.message);
      return found && issue.severity !== "info" ? [Number(found[1])] : [];
    }),
  );
}
