// SPIKE, throwaway. The Chrome side of the parity test: draw a saved image with the editor's own
// react-konva interpreter (SpecNode) at full size, wait for pictures and fonts, export a PNG + tree.
import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Layer, Stage } from "react-konva";
import { describeScene, sourcesOf, treeOf } from "./core/describe.js";
import { needs } from "./core/resolve.js";
import { sceneFor } from "./core/scenes.js";
import { ensureFonts } from "./app/assets.js";
import { AssetReport, SpecNode } from "./app/SpecNode.jsx";

const root = createRoot(document.getElementById("root"));

function Scene({ specs, size, onStage }) {
  const ref = useRef(null);
  useEffect(() => {
    onStage(ref.current);
  }, [onStage]);
  return (
    <Stage ref={ref} width={size.width} height={size.height}>
      <Layer>
        {specs.map((s) => (
          <SpecNode key={s.attrs.id} spec={s} />
        ))}
      </Layer>
    </Stage>
  );
}

window.renderImage = async (key, given) => {
  const project = given ?? (await (await fetch("/api/project")).json());
  const scene = sceneFor(project, key);
  await ensureFonts(needs(scene.nodes).fonts);
  await document.fonts.ready;
  const specs = describeScene(scene);
  const wanted = new Set(sourcesOf(specs));
  const loaded = new Set();
  let done;
  const ready = new Promise((r) => (done = r));
  window.__pending = () => [...wanted].filter((s) => !loaded.has(s));
  const report = (src) => {
    loaded.add(src);
    if ([...wanted].every((s) => loaded.has(s))) done();
  };
  if (!wanted.size) done();
  let stage = null;
  flushSync(() =>
    root.render(
      <AssetReport.Provider value={report}>
        <Scene key={key + Date.now()} specs={specs} size={scene.size} onStage={(s) => (stage = s)} />
      </AssetReport.Provider>,
    ),
  );
  await ready;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  stage.draw();
  const tree = treeOf(stage);
  const blob = await new Promise((r) => stage.toCanvas({ pixelRatio: 1 }).toBlob(r, "image/png"));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { b64: btoa(s), tree };
};
window.ready = true;
