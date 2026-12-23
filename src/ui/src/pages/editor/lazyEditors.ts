import { lazyChunk } from "../../lazyChunk";

/** The desktop's image editor, whose canvas (Konva) no other page parses. */
export const imageEditor = lazyChunk(() => import("./ImageEditorDialog"));

export const ImageEditorDialog = imageEditor.part((module) => module.ImageEditorDialog);

/** What edits an image's layers on its page on a phone, without a canvas. */
export const phoneLayers = lazyChunk(() => import("./phone/layerEditing"));

export const LayerValues = phoneLayers.part((module) => module.LayerValues);
export const LayerBoxes = phoneLayers.part((module) => module.LayerBoxes);
