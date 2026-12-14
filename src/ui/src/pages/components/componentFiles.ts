import {
  deleteGraphicComponent,
  getGraphicComponent,
  getLayerContext,
  getLayers,
  graphicComponentUsages,
  saveGraphicComponent,
  saveLayers,
  type RewrittenLayerFile,
} from "../../api/layers";
import { deleteComponent } from "../../layers/core/ops";
import type { Component, Context, Layer } from "../../layers/core/types";
import type { LayerTransport } from "../../layers/editor/store";
import { queryClient } from "../../shell/query";
import { layersKey } from "../editor/entryLayers";
import { assetsChanged } from "../../layers/editor/assetVersion";

export const componentLibraryKey = ["graphic-components-library"];

export function refreshComponents() {
  assetsChanged();
  void queryClient.invalidateQueries({ queryKey: componentLibraryKey });
  void queryClient.invalidateQueries({ queryKey: ["graphic-components"] });
  void queryClient.invalidateQueries({ queryKey: ["layers"] });
}

export function componentFiles(id: string) {
  const versions = new Map<string, RewrittenLayerFile>();
  const loadFiles = async (): Promise<Record<string, Layer[]>> => {
    const usages = await graphicComponentUsages(id);
    const files = await Promise.all(
      usages.map(async ({ listing, entry }) => {
        const file = { ...(await getLayers(listing, entry)), listing, entry };
        const key = `${listing}/${entry}`;
        versions.set(key, file);
        return [key, file.layers] as const;
      }),
    );
    return Object.fromEntries(files);
  };
  const transport: LayerTransport = {
    load: async () => {
      const fresh = await getGraphicComponent(id);
      await loadFiles();
      return { layers: fresh.component.elements, ...fresh };
    },
    save: async (layers, version, document) => {
      if (!document?.component) throw new Error("Missing component definition");
      for (const [key, rewritten] of Object.entries(document.files)) {
        const file = versions.get(key);
        if (!file)
          throw new Error("An image using this component could not be read. Reopen the editor.");
        if (JSON.stringify(file.layers) === JSON.stringify(rewritten)) continue;
        const saved = await saveLayers(file.listing, file.entry, rewritten, file.version);
        versions.set(key, { ...file, ...saved });
        queryClient.setQueryData(layersKey(file.listing, file.entry), saved);
      }
      const saved = await saveGraphicComponent(document.component, version);
      queryClient.setQueryData(["graphic-component", id], saved);
      refreshComponents();
      return { layers, version: saved.version };
    },
  };
  return { loadFiles, transport };
}

export async function detachAndDelete(component: Component) {
  component = (await getGraphicComponent(component.id)).component;
  const usages = await graphicComponentUsages(component.id);
  const files: RewrittenLayerFile[] = [];
  const contexts: Record<string, Context> = {};
  for (const { listing, entry } of usages) {
    const [file, data] = await Promise.all([
      getLayers(listing, entry),
      getLayerContext(listing, entry),
    ]);
    files.push({ ...file, listing, entry });
    contexts[`${listing}/${entry}`] = data.context;
  }
  const rewritten = deleteComponent(
    Object.fromEntries(files.map((file) => [`${file.listing}/${file.entry}`, file.layers])),
    component,
    contexts,
  );
  await deleteGraphicComponent(
    component.id,
    files.map((file) => ({
      ...file,
      layers: rewritten[`${file.listing}/${file.entry}`] ?? file.layers,
    })),
  );
  refreshComponents();
}
