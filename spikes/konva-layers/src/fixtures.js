// SPIKE, throwaway: scenes the parity test renders in both Node and Chrome. Worst cases on purpose.
import { BLENDS, SCENE } from "./scene.js";

const base = { background: SCENE.background };
const sticker = (i, extra) => ({ id: `s${i}`, type: "sticker", src: "assets/sticker-font.svg", left: 260 + (i % 3) * 760, top: 300 + Math.floor(i / 3) * 700, angle: i * 9 - 30, scale: 0.8, opacity: 1, blend: "source-over", ...extra });
const polaroid = (i, extra) => ({ id: `p${i}`, type: "polaroid", image: "assets/photo.jpg", caption: "Bear", left: 420 + i * 600, top: 1024, angle: i * 7 - 8, scale: 0.85, saturation: 0, opacity: 1, blend: "source-over", ...extra });
const text = (id, extra) => ({ id, type: "text", text: "Your pet, hand drawn", left: 1024, top: 220, angle: -4, scale: 1, width: 900, fontSize: 118, fill: "#fff7ea", shadow: true, opacity: 1, blend: "source-over", ...extra });

export const FIXTURES = {
  default: SCENE,
  "every-blend": { ...base, layers: BLENDS.map((blend, i) => sticker(i, { blend })) },
  "saturation-and-rotation": { ...base, layers: [polaroid(0, { saturation: -1 }), polaroid(1, { saturation: 0.6, angle: 25, scale: 1.1 }), polaroid(2, { saturation: 1, angle: -33 })] },
  "text-near-wrap": {
    ...base,
    layers: [
      text("a", { text: "Your pet, hand drawn by me", top: 260 }),
      text("b", { text: "A long caption that must wrap onto several lines the same way", top: 900, width: 1300, fontSize: 96, angle: 3 }),
      text("c", { text: "Tight", top: 1600, width: 250, fontSize: 118, shadow: false, fill: "#c8733a" }),
      polaroid(2, { caption: "Bear and Biscuit, summer 2026", top: 1500, left: 1600 }),
    ],
  },
  "hidden-and-opacity": {
    ...base,
    layers: [
      { id: "v", type: "vignette", strength: 1, blend: "multiply", opacity: 0.7 },
      text("hidden", { hidden: true }),
      sticker(4, { opacity: 0.4, scale: 2 }),
      polaroid(0, { opacity: 0.6, blend: "multiply", top: 1600 }),
    ],
  },
};
