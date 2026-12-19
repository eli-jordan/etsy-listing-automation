import { lazy } from "react";

/** The image editor, loaded with the first image opened so no other page parses the canvas
 * (Konva). */
export const ImageEditorDialog = lazy(() =>
  import("./ImageEditorDialog").then((module) => ({ default: module.ImageEditorDialog })),
);
