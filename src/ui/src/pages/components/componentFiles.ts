import { ApiError } from "../../api/client";
import {
  type ComponentUsage,
  deleteGraphicComponent,
  getGraphicComponent,
  getLayerContext,
  getLayers,
  graphicComponentUsages,
  type LayerFile,
  type RewrittenLayerFile,
  saveGraphicComponent,
  saveLayers,
} from "../../api/layers";
import { deleteComponent, followVariables, type Identities } from "../../layers/core/ops";
import type { Component, Context, Layer, Value } from "../../layers/core/types";
import { componentsChanged } from "../../layers/editor/assetVersion";
import type { ComponentEditing, LayerTransport } from "../../layers/editor/store";
import { queryClient } from "../../shell/query";
import { layersKey } from "../editor/entryLayers";

export const libraryKey = ["graphic-components-library"];
const ATTEMPTS = 3;

/** Every picture that may show the component loads again, and the library counts again. */
function refresh() {
  componentsChanged();
  void queryClient.invalidateQueries({ queryKey: libraryKey });
  void queryClient.invalidateQueries({ queryKey: ["graphic-components"] });
}

export function componentTransport(id: string): LayerTransport {
  return {
    load: async () => {
      const { component, version } = await getGraphicComponent(id);
      return { layers: component.elements, component, version };
    },
    save: async (layers, version, document) => {
      if (!document?.component) throw new Error("There is no component to save.");
      const saved = await saveGraphicComponent(document.component, version);
      refresh();
      return { layers, version: saved.version };
    },
  };
}

/** Rewrites one image's layers from a fresh read, so an edit made on the image meanwhile is
 * kept: the rewrite runs again over it instead of replacing it. */
async function rewriteLayers(
  { listing, entry }: ComponentUsage,
  rewrite: (layers: Layer[]) => Layer[],
  attempt = 1,
): Promise<void> {
  const file = await getLayers(listing, entry);
  const layers = rewrite(file.layers);
  if (JSON.stringify(layers) === JSON.stringify(file.layers)) return;
  let saved: LayerFile;
  try {
    saved = await saveLayers(listing, entry, layers, file.version);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 412) throw error;
    if (attempt === ATTEMPTS)
      throw new Error(`${listing} keeps changing, so its copy couldn't follow. Retry the save.`, {
        cause: error,
      });
    return rewriteLayers({ listing, entry }, rewrite, attempt + 1);
  }
  queryClient.setQueryData(layersKey(listing, entry), saved);
}

/** The component's copies on images, kept to its variables one image at a time. */
export function componentCopies(id: string, start: Identities): ComponentEditing["copies"] {
  let done = start;
  // Images already past `done`, when an earlier pass stopped partway.
  const ahead = new Map<string, Identities>();
  const kept = new Map<string, Map<string, Value>>();
  return {
    restart: (variables) => {
      done = variables;
    },
    follow: async (variables) => {
      if (ahead.size === 0 && JSON.stringify(done) === JSON.stringify(variables)) return;
      for (const usage of await graphicComponentUsages(id)) {
        const image = `${usage.listing}/${usage.entry}`;
        const from = ahead.get(image) ?? done;
        const dropped = kept.get(image) ?? new Map<string, Value>();
        kept.set(image, dropped);
        await rewriteLayers(usage, (layers) =>
          followVariables(layers, id, from, variables, dropped),
        );
        ahead.set(image, variables);
      }
      done = variables;
      ahead.clear();
    },
  };
}

/** Detaches every copy into the parts it shows now, then deletes the component: one request,
 * which the server refuses whole if any image changed since. */
export async function detachAndDelete(id: string): Promise<void> {
  const [{ component }, usages] = await Promise.all([
    getGraphicComponent(id),
    graphicComponentUsages(id),
  ]);
  const images = await Promise.all(
    usages.map(async ({ listing, entry }) => {
      const [file, { context }] = await Promise.all([
        getLayers(listing, entry),
        getLayerContext(listing, entry),
      ]);
      return { file: { ...file, listing, entry }, context };
    }),
  );
  await deleteGraphicComponent(
    id,
    images.map(({ file, context }) => detached(file, component, context)),
  );
  // The delete answers no new versions, so an image opened next must read its file again.
  for (const { listing, entry } of usages)
    queryClient.removeQueries({ queryKey: layersKey(listing, entry) });
  refresh();
}

function detached(
  file: RewrittenLayerFile,
  component: Component,
  context: Context,
): RewrittenLayerFile {
  const { image = file.layers } = deleteComponent({ image: file.layers }, component, {
    image: context,
  });
  return { ...file, layers: image };
}
