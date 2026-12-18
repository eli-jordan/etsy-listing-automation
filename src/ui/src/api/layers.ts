import { client, dataOf } from "./client";
import type { components } from "./schema";
import type { Component, Context, Layer } from "../layers/core/types";

type Schemas = components["schemas"];

/* The wire's layer and component schemas are open where the core's types are exact (an
 * element's drawing attributes are its extra keys), so these functions speak the core's types:
 * the server checks each against the shared `layers-schema.json`. */

/** An image's layer file: bottom first, and the version the next save names. */
export interface LayerFile {
  layers: Layer[];
  version: string;
}
/** The core's `Context` for one image; its pictures are values `layerPictureUrl` takes. */
export interface LayerContext {
  context: Context;
}
export interface VersionedComponent {
  component: Component;
  version: string;
}
export type ComponentSummary = VersionedComponent &
  Pick<Schemas["ComponentSummaryBody"], "variable_count" | "usage_count">;
export type ComponentUsage = Schemas["ComponentUsage"];
/** A layer file `ops.deleteComponent` rewrote, at the version it was read. */
export interface RewrittenLayerFile extends LayerFile {
  listing: string;
  entry: string;
}

const entryPath = (listing: string, entry: string) => ({
  params: { path: { name: listing, entry } },
});
const componentPath = (id: string) => ({ params: { path: { component_id: id } } });

export async function getLayers(listing: string, entry: string): Promise<LayerFile> {
  const found = await dataOf(
    client.GET("/api/listings/{name}/layers/{entry}", entryPath(listing, entry)),
  );
  return found as LayerFile;
}

/** Refused with a `412` (`stale`) when the file changed since `version`; an empty list deletes it. */
export async function saveLayers(
  listing: string,
  entry: string,
  layers: Layer[],
  version: string,
): Promise<LayerFile> {
  const body = { layers, version } as Schemas["LayerFileSave"];
  const saved = await dataOf(
    client.PUT("/api/listings/{name}/layers/{entry}", { ...entryPath(listing, entry), body }),
  );
  return saved as LayerFile;
}

export async function getLayerContext(listing: string, entry: string): Promise<LayerContext> {
  const found = await dataOf(
    client.GET("/api/listings/{name}/layers/{entry}/context", entryPath(listing, entry)),
  );
  return found as LayerContext;
}

/** `includeUsage: false` skips counting each component's users (every `usage_count` is 0). */
export async function listGraphicComponents(includeUsage = true): Promise<ComponentSummary[]> {
  const query = includeUsage ? {} : { params: { query: { include_usage: false } } };
  return (await dataOf(client.GET("/api/graphic-components", query))) as ComponentSummary[];
}

/** An empty 800 × 600 "New component N". */
export async function createGraphicComponent(): Promise<VersionedComponent> {
  return (await dataOf(client.POST("/api/graphic-components"))) as VersionedComponent;
}

export async function getGraphicComponent(id: string): Promise<VersionedComponent> {
  const found = await dataOf(
    client.GET("/api/graphic-components/{component_id}", componentPath(id)),
  );
  return found as VersionedComponent;
}

/** Refused with a `412` (`stale`) when the file changed since `version`. */
export async function saveGraphicComponent(
  component: Component,
  version: string,
): Promise<VersionedComponent> {
  const body = { component, version } as Schemas["ComponentSave"];
  const saved = await dataOf(
    client.PUT("/api/graphic-components/{component_id}", { ...componentPath(component.id), body }),
  );
  return saved as VersionedComponent;
}

/** The images with a copy of the component, each once. */
export function graphicComponentUsages(id: string): Promise<ComponentUsage[]> {
  return dataOf(client.GET("/api/graphic-components/{component_id}/usages", componentPath(id)));
}

/** Saves every rewritten file, then deletes the component; a stale file (`412`) or an image
 * left out of `files` (`409`) refuses all. */
export async function deleteGraphicComponent(
  id: string,
  files: RewrittenLayerFile[],
): Promise<void> {
  const body = { files } as Schemas["ComponentDelete"];
  await client.POST("/api/graphic-components/{component_id}/delete", {
    ...componentPath(id),
    body,
  });
}
