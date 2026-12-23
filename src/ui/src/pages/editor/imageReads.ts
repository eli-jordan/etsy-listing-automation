import { useState } from "react";
import {
  type ComponentSummary,
  getLayerContext,
  getLayers,
  type LayerContext,
  type LayerFile,
} from "../../api/layers";
import { graphicComponentDefinitionsQuery } from "../../api/queries";
import type { Component } from "../../layers/core/types";
import { useData } from "../../shell/query";
import type { ListingDetail } from "../../types";
import { layersKey } from "./entryLayers";

/** What editing one image's layers starts from. */
export interface LoadedLayers {
  file: LayerFile;
  context: LayerContext;
  components: Component[];
}

/** An image's layer context, read again whenever the listing saves (its sample, fields). */
function contextQuery(detail: ListingDetail, entry: string) {
  return {
    queryKey: ["layer-context", detail.name, entry, detail.modified_at ?? ""],
    queryFn: () => getLayerContext(detail.name, entry),
    placeholderData: (previous: LayerContext | undefined) => previous,
  };
}

export const useLayerContext = (detail: ListingDetail, entry: string) =>
  useData(contextQuery(detail, entry));

export const componentsOf = (rows: ComponentSummary[]) => rows.map((row) => row.component);

/** An image's layer file, its context and the graphic components, once all have loaded. The
 * image is read anew on opening: editing a cached file that changed since would only conflict. */
export function useImageLayers(
  detail: ListingDetail,
  entry: string,
): { failure: string; loaded: LoadedLayers | null } {
  const [opened, setOpened] = useState(false);
  const file = useData({
    queryKey: layersKey(detail.name, entry),
    queryFn: () => getLayers(detail.name, entry),
    staleTime: Infinity,
    refetchOnMount: "always",
  });
  const context = useData({ ...contextQuery(detail, entry), refetchOnMount: "always" });
  const components = useData({
    ...graphicComponentDefinitionsQuery,
    select: componentsOf,
  });
  const failed = [file, context, components].find((read) => read.error)?.error;
  if (failed) return { failure: `Couldn't open this image: ${failed.message}`, loaded: null };
  // Only opening waits: a later read (the listing saved) must not close an editor in use.
  const fresh = file.isFetchedAfterMount && context.isFetchedAfterMount;
  if (fresh && !opened) setOpened(true);
  if (!(fresh || opened) || !file.data || !context.data || !components.data)
    return { failure: "", loaded: null };
  return {
    failure: "",
    loaded: { file: file.data, context: context.data, components: components.data },
  };
}
