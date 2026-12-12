// SPIKE, throwaway. Browser-side pictures and fonts, loaded once each.
import { sizedSvg } from "../core/describe.js";

const images = new Map();

export function loadImage(src) {
  if (!images.has(src)) {
    images.set(
      src,
      (async () => {
        let url = src;
        if (src.endsWith(".svg")) {
          const text = await (await fetch(src)).text();
          url = URL.createObjectURL(new Blob([sizedSvg(text)], { type: "image/svg+xml" }));
        }
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = url;
        await img.decode();
        return img;
      })(),
    );
  }
  return images.get(src);
}

const fonts = new Map();
const listeners = new Set();
let version = 0;

export const fontVersion = () => version;
export function onFontsChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Loads the same TTF the Node renderer uses (via the dev server's cache). */
export function ensureFont(family, weight = 400) {
  const key = `${family}|${weight}`;
  if (!fonts.has(key)) {
    fonts.set(
      key,
      (async () => {
        const res = await fetch(`/api/fonts/file?family=${encodeURIComponent(family)}&weight=${weight}`);
        if (!res.ok) throw new Error(`font ${family}: ${res.status}`);
        const actual = res.headers.get("x-font-weight") ?? String(weight);
        const face = new FontFace(family, await res.arrayBuffer(), { weight: actual });
        document.fonts.add(await face.load());
        version += 1;
        listeners.forEach((l) => l());
      })().catch((e) => console.warn(e)),
    );
  }
  return fonts.get(key);
}

export const ensureFonts = (list) => Promise.all(list.map((f) => ensureFont(f.family, f.weight)));

/** A picture's natural size (for a new image element's aspect ratio). */
export async function naturalSize(src) {
  const img = await loadImage(src);
  return { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height };
}

let catalogue = null;
export function fontCatalogue() {
  catalogue ??= fetch("/api/fonts/catalogue").then((r) => r.json());
  return catalogue;
}

const previews = new Set();
/** A tiny Google CSS load with only the family's own name's glyphs, for the picker. Renamed to
 *  "preview: <family>" so the subset never stands in for the canvas's full TTF. */
export const previewFamily = (family) => `preview: ${family}`;
export function previewFont(family) {
  if (previews.has(family)) return;
  previews.add(family);
  fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}&text=${encodeURIComponent(family)}&display=block`)
    .then((r) => r.text())
    .then((css) => {
      const style = document.createElement("style");
      style.textContent = css.replaceAll(`font-family: '${family}'`, `font-family: '${previewFamily(family)}'`);
      document.head.appendChild(style);
    })
    .catch(() => {});
}
