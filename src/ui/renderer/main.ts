// The Node layer renderer: one warm process per render run, JSON lines on stdin and stdout
// (technical design, *The Node renderer*). Konva draws through konva/napi-backend on
// @napi-rs/canvas, the backend that matched Chrome on every spike scene (P6, the prototype's
// README, *Node backend comparison*). Konva and the canvas are installed beside this bundle by
// `etsy-listings setup`, so they stay external to it.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { GlobalFonts, loadImage } from "@napi-rs/canvas";
import "konva/napi-backend";
import Konva from "konva";
import { sizedSvg } from "../src/layers/core/describe";
import { handle, type Backend, type FontFile } from "./protocol";

const own = fileURLToPath(import.meta.url);
const require = createRequire(own);
const canvasVersion = (require("@napi-rs/canvas/package.json") as { version: string }).version;
const renderer = createHash("sha256")
  .update(await readFile(own))
  .digest("hex");

const registered = new Set<string>();
async function registerFont({ family, file }: FontFile) {
  if (registered.has(`${family}|${file}`)) return;
  if (!GlobalFonts.registerFromPath(file, family)) throw new Error(`Could not load font ${file}`);
  registered.add(`${family}|${file}`);
}

const backend: Backend = {
  api: Konva,
  loadImage: async (file) =>
    file.toLowerCase().endsWith(".svg")
      ? loadImage(Buffer.from(sizedSvg(await readFile(file, "utf8"))))
      : loadImage(await readFile(file)),
  registerFont,
  pixels: (stage) => {
    const canvas = stage.toCanvas({ pixelRatio: 1 });
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The canvas has no 2D context");
    return context.getImageData(0, 0, canvas.width, canvas.height).data;
  },
  write: (out, bytes) => writeFile(out, bytes),
  versions: () => ({ renderer, konva: Konva.version, canvas: canvasVersion }),
};

// One request at a time, in order: the Python worker waits for each answer before the next.
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  if (!line.trim()) continue;
  process.stdout.write(`${JSON.stringify(await handle(line, backend))}\n`);
}
