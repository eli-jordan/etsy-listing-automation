import { pictureOf } from "./assets";

/** As wide as a whole mockup image, so a sticker is sharp at any size on one. */
const LONGEST = 2048;
const SVG_TYPE = "image/svg+xml";

/** An SVG as a PNG of the same name, and any other file as it is. The Node renderer draws SVGs
 * differently from a browser (it ignores a `stroke-width` set in a stylesheet, and blend modes),
 * so a layer's own SVG would look different on Etsy. */
export async function asPng(file: File): Promise<File> {
  if (file.type !== SVG_TYPE && !/\.svg$/i.test(file.name)) return file;
  const png = await drawn(await file.text()).catch(() => null);
  if (!png) throw new Error(`${file.name} is not a readable SVG`);
  return new File([png], file.name.replace(/\.svg$/i, ".png"), { type: "image/png" });
}

async function drawn(source: string): Promise<Blob | null> {
  const svg = new DOMParser().parseFromString(source, SVG_TYPE).documentElement;
  if (!(svg instanceof SVGSVGElement) || svg.querySelector("parsererror")) return null;
  const { width, height } = await drawingSize(svg);
  const scale = LONGEST / Math.max(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  svg.setAttribute("width", String(canvas.width));
  svg.setAttribute("height", String(canvas.height));
  canvas.getContext("2d")?.drawImage(await picture(svg), 0, 0);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

const picture = (svg: SVGSVGElement) =>
  pictureOf(new Blob([new XMLSerializer().serializeToString(svg)], { type: SVG_TYPE }));

/** Gives an SVG that only says its size the `viewBox` it needs to be drawn larger. */
async function drawingSize(svg: SVGSVGElement): Promise<{ width: number; height: number }> {
  const box = svg.viewBox.baseVal;
  if (box && box.width > 0 && box.height > 0) return box;
  const { naturalWidth: width, naturalHeight: height } = await picture(svg);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  return { width, height };
}
