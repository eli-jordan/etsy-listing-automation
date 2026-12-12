// SPIKE, throwaway. The editor and the Chrome render page mount the same <SceneStage>. What each
// layer looks like comes from describe.js; this file only adds the editor's handles and handlers.
import { useEffect, useRef } from "react";
import { Layer, Stage, Transformer } from "react-konva";
import { describeLayer, describeScene } from "./describe.js";
import { SIZE, readBack } from "./scene.js";
import { SpecNode } from "./SpecNode.jsx";

export { AssetReport } from "./SpecNode.jsx";

function handlersFor(layer, spec, { editable, onSelect, onChange, onEditText }) {
  const live = editable && !spec.attrs.locked;
  return {
    draggable: live,
    listening: live,
    onMouseDown: () => onSelect?.(layer.id),
    onTap: () => onSelect?.(layer.id),
    onDragEnd: (e) => onChange?.(layer.id, readBack(e.target)),
    onTransformEnd: (e) => onChange?.(layer.id, readBack(e.target)),
    ...(layer.type === "text" && {
      onDblClick: (e) => onEditText?.(layer, e.target),
      onDblTap: (e) => onEditText?.(layer, e.target),
    }),
  };
}

/** The whole picture: the mockup, then each layer in paint order. `size` is the stage's pixel size. */
export function SceneStage({ scene, size, stageRef, editable = false, selected = null, onSelect, onChange, onEditText }) {
  const nodes = useRef({});
  const transformer = useRef(null);
  useEffect(() => {
    const t = transformer.current;
    if (!t) return;
    const n = selected && nodes.current[selected];
    t.nodes(n && n.listening() ? [n] : []);
    t.getLayer()?.batchDraw();
  });
  const ctx = { editable, onSelect, onChange, onEditText };
  const [background] = describeScene({ ...scene, layers: [] });
  const k = size / SIZE;
  return (
    <Stage ref={stageRef} width={size} height={size} scaleX={k} scaleY={k} onMouseDown={(e) => e.target === e.target.getStage() && onSelect?.(null)}>
      <Layer>
        <SpecNode spec={background} handlers={{ listening: editable, onMouseDown: () => onSelect?.(null) }} />
        {scene.layers.map((layer) => {
          const spec = describeLayer(layer);
          return <SpecNode key={layer.id} spec={spec} handlers={handlersFor(layer, spec, ctx)} nodeRef={(n) => (nodes.current[layer.id] = n)} />;
        })}
        {editable && (
          <Transformer
            ref={transformer}
            anchorFill="#c8733a"
            anchorStroke="#fff"
            borderStroke="#c8733a"
            anchorSize={11}
            anchorCornerRadius={6}
            rotateAnchorOffset={26}
            keepRatio
            enabledAnchors={["top-left", "top-right", "bottom-left", "bottom-right"]}
          />
        )}
      </Layer>
    </Stage>
  );
}
