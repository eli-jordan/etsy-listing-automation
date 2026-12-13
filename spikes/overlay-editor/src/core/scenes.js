// SPIKE, throwaway. A saved project's image (by key) or preset (by "preset:<id>") as a scene, the
// same for the Node renderer and the Chrome render page.
import { SIZE } from "./model.js";
import { resolveNodes } from "./resolve.js";

export function ctxFor(project, key) {
  for (const listing of project.listings) {
    const image = listing.images.find((i) => i.key === key);
    if (image) return { listing, image, fields: project.fields?.[listing.name] ?? [] };
  }
  return null;
}

export function sceneFor(project, key) {
  const ctx = ctxFor(project, key);
  if (!ctx) throw new Error(`no image ${key}`);
  const nodes = project.images[key]?.elements ?? [];
  return { background: ctx.image.src, size: { width: SIZE, height: SIZE }, nodes: resolveNodes(nodes, project.presets, ctx) };
}

/** Every image in the project that has overlays. */
export const keysWithOverlays = (project) => Object.entries(project.images).filter(([, v]) => v.elements.length).map(([k]) => k);
