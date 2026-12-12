// SPIKE, throwaway. Small previews and full-size exports, built with the same imperative
// interpreter the Node renderer uses (core/build.js), from the same description.
import Konva from "konva";
import { useEffect, useState } from "react";
import { buildStage } from "../core/build.js";
import { SIZE } from "../core/model.js";
import { needs, resolveNodes } from "../core/resolve.js";
import { ensureFonts, loadImage } from "./assets.js";

const cache = new Map();
let queue = Promise.resolve();

async function render(scene, pixelRatio, mime = "image/png") {
  const resolved = scene.nodes;
  await ensureFonts(needs(resolved).fonts);
  await document.fonts.ready;
  const holder = document.createElement("div");
  const stage = await buildStage(Konva, scene, loadImage, { container: holder });
  const url = stage.toDataURL({ pixelRatio, mimeType: mime, quality: 0.85 });
  stage.destroy();
  return url;
}

/** A gallery image with its overlays. */
export function imageScene(nodes, presets, ctx) {
  return { background: ctx.image.src, size: { width: SIZE, height: SIZE }, nodes: resolveNodes(nodes, presets, ctx) };
}

/** A preset on its own, filled from ctx (and optional overrides). */
export function presetScene(preset, ctx, values = {}) {
  const node = { id: "thumb", type: "instance", preset: preset.id, x: preset.width / 2, y: preset.height / 2, rotation: 0, scale: 1, values };
  return { background: null, size: { width: preset.width, height: preset.height }, nodes: resolveNodes([node], [preset], ctx) };
}

/** Renders `scene` to a data URL `px` wide, memoised by content. */
export function useThumb(scene, px, deps) {
  const key = JSON.stringify([scene?.background, scene?.size, scene?.nodes, px]);
  const [url, setUrl] = useState(cache.get(key) ?? null);
  useEffect(() => {
    if (!scene) return;
    if (cache.has(key)) return setUrl(cache.get(key));
    let live = true;
    const t = setTimeout(() => {
      queue = queue
        .then(() => render(scene, px / scene.size.width, scene.background ? "image/jpeg" : "image/png"))
        .then((u) => {
          cache.set(key, u);
          if (live) setUrl(u);
        })
        .catch((e) => console.warn("thumb", e));
    }, 120);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return url;
}

export async function exportPng(scene, filename) {
  const url = await render(scene, 1);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
}
