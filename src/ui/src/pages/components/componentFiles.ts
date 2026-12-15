import { ApiError } from "../../api/client";
import {
  type ComponentUsage,
  deleteGraphicComponent,
  getGraphicComponent,
  getLayerContext,
  getLayers,
  graphicComponentUsages,
  type LayerFile,
  saveGraphicComponent,
  saveLayers,
  type VersionedComponent,
} from "../../api/layers";
import { graphicComponentsQuery } from "../../api/queries";
import {
  deleteComponent,
  followVariables,
  type Identities,
  type Identity,
} from "../../layers/core/ops";
import type { Component, Layer, Value, Variable } from "../../layers/core/types";
import { componentsChanged } from "../../layers/editor/assetVersion";
import type { EditorDocument, SavedDocument } from "../../layers/editor/savedDocument";
import { queryClient } from "../../shell/query";
import { layersKey } from "../editor/entryLayers";

const ATTEMPTS = 3;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Every picture that may show the component loads again, and the library counts again. */
function refresh() {
  componentsChanged();
  void queryClient.invalidateQueries({ queryKey: graphicComponentsQuery.queryKey });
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
  if (same(layers, file.layers)) return;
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

const documentOf = (component: Component): EditorDocument => ({
  layers: component.elements,
  fields: [],
  files: {},
  component,
  variableKeys: {},
});
const identitiesOf = (component: Component, keys: Record<string, string> = {}): Identities =>
  Object.fromEntries(
    component.variables.map(({ name, kind }) => [name, { key: keys[name] ?? name, kind }]),
  );

const missingFrom = (others: Variable[], variables: Variable[]) =>
  variables.filter(({ name }) => !others.some((other) => other.name === name));

/** The variable another window renamed. Identities don't survive a reload, so a rename shows as
 * one variable gone and one new; unless exactly one of each has the same type, it is a guess. */
function renamedElsewhere(before: Variable[], now: Variable[]): string | undefined {
  const [gone, ...moreGone] = missingFrom(now, before);
  const [added, ...moreAdded] = missingFrom(before, now);
  const sure = moreGone.length + moreAdded.length === 0 && gone?.kind === added?.kind;
  return sure ? gone?.name : undefined;
}

/** A graphic component and the values its copies on images hold. The component is written first,
 * so a refused save touches no image; its copies then follow one image at a time. */
export class ComponentDocument implements SavedDocument {
  readonly opened: EditorDocument;
  version: string;
  private component: Component;
  /** The variables every image follows. */
  private followed: Identities;
  /** The variables on disk, until every image follows them. */
  private following: Identities | null = null;
  /** Images already past `followed`, when a pass stopped partway. */
  private readonly ahead = new Map<string, Identities>();
  private readonly kept = new Map<string, Map<string, Value>>();
  /** Names another window gave variables, which copies may hold values under, and the variable
   * each is, when that is sure. */
  private readonly foreign = new Map<string, Identity | undefined>();

  constructor({ component, version }: VersionedComponent) {
    this.opened = documentOf(component);
    this.component = component;
    this.version = version;
    this.followed = identitiesOf(component);
  }

  async save({ component, variableKeys }: EditorDocument) {
    if (!component) throw new Error("There is no component to save.");
    await this.follow();
    if (!same(component, this.component)) {
      this.version = (await saveGraphicComponent(component, this.version)).version;
      this.component = component;
      refresh();
    }
    this.following = identitiesOf(component, variableKeys);
    await this.follow();
  }

  async rebase() {
    const before = this.component.variables;
    await this.read();
    const now = this.component.variables;
    const renamed = renamedElsewhere(before, now);
    const variable = renamed === undefined ? undefined : this.variableNamed(renamed);
    for (const { name } of missingFrom(before, now)) this.foreign.set(name, variable);
  }

  async reload() {
    await this.follow();
    await this.read();
    this.followed = identitiesOf(this.component);
    this.foreign.clear();
    return documentOf(this.component);
  }

  async readListing() {
    return { fields: [], files: {} };
  }

  private async read() {
    ({ component: this.component, version: this.version } = await getGraphicComponent(
      this.component.id,
    ));
  }

  private variableNamed(name: string): Identity | undefined {
    return this.foreign.has(name) ? this.foreign.get(name) : this.followed[name];
  }

  /** The foreign names whose values `variables` has a place for; values under the others stay
   * where they are. */
  private placed(variables: Identities): Identities {
    const known = Object.values(variables);
    const placed: Identities = {};
    for (const [name, variable] of this.foreign) {
      const at = known.some((v) => same(v, variable)) ? variable : variables[name];
      if (at) placed[name] = at;
    }
    return placed;
  }

  /** Carries the values every copy holds to the variables on disk; safe to repeat after a failure. */
  private async follow() {
    const { following, followed, ahead } = this;
    if (following === null) return;
    const placed = this.placed(following);
    const from = { ...followed, ...placed };
    if (ahead.size > 0 || !same(from, following)) {
      const { id } = this.component;
      for (const usage of await graphicComponentUsages(id)) {
        const image = `${usage.listing}/${usage.entry}`;
        const dropped = this.kept.get(image) ?? new Map<string, Value>();
        this.kept.set(image, dropped);
        await rewriteLayers(usage, (layers) =>
          followVariables(layers, id, ahead.get(image) ?? from, following, dropped),
        );
        ahead.set(image, following);
      }
      this.followed = following;
      ahead.clear();
    }
    for (const name of Object.keys(placed)) this.foreign.delete(name);
    this.following = null;
  }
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
    images.map(({ file, context }) => ({
      ...file,
      layers: deleteComponent(file.layers, component, context),
    })),
  );
  // The delete answers no new versions, so an image opened next must read its file again.
  for (const { listing, entry } of usages)
    queryClient.removeQueries({ queryKey: layersKey(listing, entry) });
  refresh();
}
