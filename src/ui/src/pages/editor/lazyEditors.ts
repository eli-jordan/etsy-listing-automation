import { lazyChunk } from "../../lazyChunk";

/** The desktop's image editor, whose canvas (Konva) no other page parses. */
export const imageEditor = lazyChunk(() => import("./ImageEditorDialog"));

export const ImageEditorDialog = imageEditor.part((module) => module.ImageEditorDialog);

/** What edits an image's layers on its page on a phone, without a canvas. */
export const phoneLayers = lazyChunk(() => import("./phone/layerEditing"));

/** What saves before the way back to a batch's review, for a listing that review opened. */
export const reviewLeaving = lazyChunk(() => import("./ReviewLeaving"));

export const ReviewLeaving = reviewLeaving.part((module) => module.ReviewLeaving);

export const LayerValues = phoneLayers.part((module) => module.LayerValues);
export const LayerBoxes = phoneLayers.part((module) => module.LayerBoxes);
