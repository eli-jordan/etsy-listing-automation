// The browser side of the parity test (tests/browser/test_layer_parity_browser.py): the same
// protocol and shared core as main.ts, drawn by Konva's browser build on Chrome's canvas, and
// by the image editor's react-konva interpreter (SpecNode). Built to dist-renderer/parity.js
// for the test only; the wheel never carries it.
import Konva from "konva";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Layer, Stage } from "react-konva";
import { describeScene, sizedSvg, sourcesOf } from "../src/layers/core/describe";
import { resolveNodes } from "../src/layers/core/resolve";
import { SpecNode } from "../src/layers/editor/SpecNode";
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

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** The same request drawn as the image editor draws it (PR 5a): the shared description
 * interpreted by react-konva's SpecNode, with each picture loaded before it mounts. */
async function renderLayersEditor(req: DrawRequest) {
  for (const font of req.fonts) await registerFont(font);
  const base = req.base ?? undefined;
  const nodes = resolveNodes(req.layers, req.components, req.context);
  const specs = describeScene({ size: req.size, nodes, ...(base ? { background: base } : {}) });
  const pictures = new Map<string, Promise<HTMLImageElement>>();
  const load = (src: string) => {
    const known = pictures.get(src) ?? loadImage(req.assets[src] ?? src);
    pictures.set(src, known);
    return known;
  };
  await Promise.all(sourcesOf(specs).map(load));
  const holder = document.body.appendChild(document.createElement("div"));
  const root = createRoot(holder);
  let stage: Konva.Stage | null = null;
  flushSync(() =>
    root.render(
      createElement(
        Stage,
        {
          ...req.size,
          ref: (mounted: Konva.Stage | null) => {
            if (mounted) stage = mounted;
          },
        },
        createElement(
          Layer,
          null,
          specs.map((spec, i) => createElement(SpecNode, { key: i, spec, load })),
        ),
      ),
    ),
  );
  // Each picture's node mounts once its promise has answered.
  for (let i = 0; i < 3; i++) await frame();
  try {
    if (stage === null) throw new Error("react-konva mounted no stage");
    return { tree: treeOf(stage) };
  } finally {
    root.unmount();
    holder.remove();
  }
}

Object.assign(window, { renderLayers, renderLayersEditor });
