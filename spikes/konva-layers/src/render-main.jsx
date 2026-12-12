import Konva from "konva";
// SPIKE, throwaway: mount the editor's <SceneStage> at 2048 off screen, wait for its pictures, export a PNG.
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { describeScene, sourcesOf, treeOf } from "./describe.js";
import { FIXTURES } from "./fixtures.js";
import { loadFont } from "./fonts.js";
import { AssetReport, SceneStage } from "./Layers.jsx";
import { SCENE, SIZE } from "./scene.js";

await loadFont();
const root = createRoot(document.getElementById("root"));

window.renderScene = async (scene = SCENE) => {
  const t0 = performance.now();
  const stage = { current: null };
  const wanted = new Set(sourcesOf(describeScene(scene)));
  const loaded = new Set();
  let done;
  const ready = new Promise((r) => (done = r));
  const report = (src, status) => {
    if (status === "loaded") loaded.add(src);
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
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // nodes mounted and finished
  stage.current.draw();
  const tree = treeOf(Konva, stage.current);
  const t1 = performance.now();
  const canvas = stage.current.toCanvas({ pixelRatio: 1 });
  const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
  const t2 = performance.now();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  const b64 = btoa(s);
  return { b64, tree, build: t1 - t0, encode: t2 - t1, transfer: performance.now() - t2 };
};
window.FIXTURES = FIXTURES;
window.ready = true;
