// The app's faces for the assist and the popup. An @font-face in a shadow root is ignored, and
// Etsy's Content-Security-Policy may refuse a font file from elsewhere, so the bytes are in the
// bundle and go straight to the document.
import figtree400 from "./fonts/figtree-latin-400-normal.woff2?inline";
import figtree600 from "./fonts/figtree-latin-600-normal.woff2?inline";
import figtree700 from "./fonts/figtree-latin-700-normal.woff2?inline";
import zillaSlab700 from "./fonts/zilla-slab-latin-700-normal.woff2?inline";

const FACES = [
  ["Zilla Slab", "700", zillaSlab700],
  ["Figtree", "400", figtree400],
  ["Figtree", "600", figtree600],
  ["Figtree", "700", figtree700],
] as const;

const bytesOf = (dataUrl: string) =>
  Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), (char) => char.charCodeAt(0));

export function addFaces(fonts: FontFaceSet) {
  for (const [family, weight, file] of FACES) fonts.add(new FontFace(family, bytesOf(file), { weight }));
}
