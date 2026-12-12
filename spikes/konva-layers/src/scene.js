// SPIKE, throwaway. The layer model (what listing.yaml would hold), the same scene as the Fabric
// spike: positions are 2048-px canvas pixels, centre-origin.

export const SIZE = 2048;
export const FONT = "Gochi Hand";
export const CARD = 580; // the Polaroid card's width at scale 1, as core/overlays/polaroid.py draws it

export const SCENE = {
  background: "assets/mockup.png",
  layers: [
    { id: "vignette", type: "vignette", strength: 0.6, blend: "multiply", opacity: 1 },
    { id: "title", type: "text", text: "Your pet, hand drawn", left: 560, top: 210, angle: -4, scale: 1, width: 900, fontSize: 118, fill: "#fff7ea", shadow: true, blend: "source-over", opacity: 1 },
    { id: "polaroid", type: "polaroid", image: "assets/photo.jpg", caption: "Bear", left: 1620, top: 1560, angle: 6, scale: 1, saturation: 0, blend: "source-over", opacity: 1 },
    { id: "sticker", type: "sticker", src: "assets/sticker-font.svg", left: 1760, top: 300, angle: 12, scale: 0.9, blend: "source-over", opacity: 1 },
  ],
};

export const BLENDS = ["source-over", "multiply", "screen", "overlay", "soft-light", "darken", "lighten", "color-burn", "difference"];

/** Card geometry shared by the React components and the Node builder. */
export function polaroidBox() {
  const pad = CARD * 0.05;
  const side = CARD - 2 * pad;
  const height = CARD * 1.2;
  return { pad, side, height, captionTop: pad + side, captionHeight: height - 2 * pad - side };
}

export function vignetteStops(strength) {
  const k = 1 - strength;
  return [0, "rgba(255,255,255,1)", 1, `rgb(${Math.round(255 * k)},${Math.round(230 * k)},${Math.round(200 * k)})`];
}

/** What a drag, rotate or resize writes back to the layer model. */
export function readBack(node) {
  return {
    left: Math.round(node.x()),
    top: Math.round(node.y()),
    angle: Math.round(node.rotation() * 10) / 10,
    scale: Math.round(node.scaleX() * 1000) / 1000,
  };
}
