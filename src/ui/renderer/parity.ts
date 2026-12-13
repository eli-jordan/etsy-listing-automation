// The browser side of the parity test (tests/browser/test_layer_parity_browser.py): the same
// protocol and shared core as main.ts, drawn by Konva's browser build on Chrome's canvas. Built
// to dist-renderer/parity.js for the test only; the wheel never carries it.
import Konva from "konva";
import { sizedSvg } from "../src/layers/core/describe";
import { draw, treeOf, type Backend, type DrawRequest, type FontFile } from "./protocol";

function picture(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${src}`));
    image.src = src;
  });
}

async function loadImage(url: string) {
  if (!url.toLowerCase().endsWith(".svg")) return picture(url);
  const svg = sizedSvg(await (await fetch(url)).text());
  return picture(URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })));
}

async function registerFont({ family, weight, file }: FontFile) {
  const face = new FontFace(family, `url(${file})`, { weight: String(weight) });
  document.fonts.add(await face.load());
}

const stageHolder = document.body.appendChild(document.createElement("div"));
stageHolder.id = "stage";

const backend: Backend = {
  api: Konva,
  container: stageHolder.id,
  loadImage,
  registerFont,
  pixels: () => new Uint8Array(),
  write: async () => undefined,
  versions: () => ({ konva: Konva.version }),
};

async function renderLayers(req: DrawRequest) {
  const { stage, issues } = await draw(backend, req);
  try {
    return { tree: treeOf(stage), issues, png: stage.toDataURL({ pixelRatio: 1 }) };
  } finally {
    stage.destroy();
  }
}

Object.assign(window, { renderLayers });
