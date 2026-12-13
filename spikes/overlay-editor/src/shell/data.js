// SPIKE, throwaway. What the app-frame pages read from the editor's store.
import { issuesFor } from "../core/resolve.js";
import { ctxOf, usagesOf } from "../app/store.js";
import { imageScene } from "../app/thumbs.js";

export const imageTitle = (img) => `${img.mockup} · ${img.colourName}`;

export const elementsOf = (s, key) => s.doc.images[key]?.elements ?? [];

/** An image with its overlays, as the shared thumbnail renderer draws it. Null when it has none. */
export function sceneOf(s, key) {
  const nodes = elementsOf(s, key);
  return nodes.length ? imageScene(nodes, s.doc.presets, ctxOf(s, key)) : null;
}

export function imageIssues(s, key) {
  const nodes = elementsOf(s, key);
  return nodes.length ? issuesFor(nodes, s.doc.presets, ctxOf(s, key)) : [];
}

/** Every image's missing values and errors, as the listing's deploy-blocking issues. */
export function listingIssues(s, listing) {
  return listing.images.flatMap((image, index) =>
    imageIssues(s, image.key).map((issue) => ({ ...issue, image, index })),
  );
}

export const usesOf = (s, presetId) => usagesOf(s.doc, presetId).length;

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
