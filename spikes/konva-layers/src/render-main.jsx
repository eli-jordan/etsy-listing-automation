// SPIKE, throwaway: mount the editor's <SceneStage> at 2048 off screen, wait for its images, export a PNG.
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { AssetReport, SceneStage } from "./Layers.jsx";
import { loadFont } from "./fonts.js";
import { SCENE, SIZE } from "./scene.js";

await loadFont();
const root = createRoot(document.getElementById("root"));

function assetsOf(scene) {
  const srcs = [scene.background];
  for (const l of scene.layers) if (l.image || l.src) srcs.push(l.image ?? l.src);
  return new Set(srcs);
}

window.renderScene = async (scene = SCENE) => {
  const t0 = performance.now();
  const stage = { current: null };
  const wanted = assetsOf(scene);
  const loaded = new Set();
  let done;
  const ready = new Promise((r) => (done = r));
  const report = (src, status) => {
    if (status === "loaded") loaded.add(src);
    if (status === "failed") throw new Error(`could not load ${src}`);
    if ([...wanted].every((s) => loaded.has(s))) done();
  };
  flushSync(() =>
    root.render(
      <AssetReport.Provider value={report}>
        <SceneStage key={t0} scene={scene} size={SIZE} stageRef={stage} />
      </AssetReport.Provider>,
    ),
  );
  await ready;
  await new Promise((r) => requestAnimationFrame(r)); // let React commit the image nodes and cache filters
  stage.current.draw();
  const t1 = performance.now();
  const canvas = stage.current.toCanvas({ pixelRatio: 1 });
  const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
  const t2 = performance.now();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  const b64 = btoa(s);
  const t3 = performance.now();
  return { b64, build: t1 - t0, encode: t2 - t1, transfer: t3 - t2 };
};
window.ready = true;
