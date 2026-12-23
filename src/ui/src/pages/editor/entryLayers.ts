import { useQueries } from "@tanstack/react-query";
import { getLayers } from "../../api/layers";
import type { CanvasMediaEntry, Issue, MediaEntry, TemplateMediaEntry } from "../../types";
import { isCanvas } from "../../media";
import { queryClient } from "../../shell/query";

/** A saved gallery image that can hold layers: a mockup, or a canvas drawn by its layers alone. */
export type EditableImage = (TemplateMediaEntry & { id: string }) | CanvasMediaEntry;

export const isEditable = (entry: MediaEntry): entry is EditableImage =>
  typeof entry !== "string" && entry.id !== undefined;

/** A saved image with layers: a canvas always has them. */
export const isLayered = (entry: MediaEntry): entry is EditableImage =>
  isEditable(entry) && (isCanvas(entry) || typeof entry.layers === "string");

/** Where an image's layer file is cached: the Images tab's tiles read it for their badge,
 * and the image editor writes each save it answers back here. */
export const layersKey = (listing: string, entry: string) => ["layers", listing, entry] as const;

/** A tile's Edit button, which has the focus again once its image's editor closes. */
export const editButtonId = (entry: string) => `edit-${entry}`;

/** The layer count of each gallery entry with layers, by entry id. */
export function useLayerCounts(
  listing: string,
  media: readonly MediaEntry[],
): Record<string, number> {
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
      const file = reads[i]?.data;
      return file ? [[entry, file.layers.length]] : [];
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
