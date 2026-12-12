import { FONT } from "./scene.js";

/** Konva draws on a canvas, which only uses a web font once it has loaded. */
export async function loadFont() {
  const face = new FontFace(FONT, "url(assets/GochiHand-Regular.ttf)");
  document.fonts.add(await face.load());
}
