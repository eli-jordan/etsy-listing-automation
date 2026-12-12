// SPIKE, throwaway. One react-konva component per layer type. The editor and the Chrome render
// page mount the same <SceneStage>, so the saved image is the editor's picture at 2048.
import Konva from "konva";
import { createContext, useContext, useEffect, useLayoutEffect, useRef } from "react";
import { Group, Image as KImage, Layer, Rect, Stage, Text, Transformer } from "react-konva";
import useImage from "use-image";
import { CARD, FONT, SIZE, polaroidBox, readBack, vignetteStops } from "./scene.js";

/** Lets the render page know when every image has loaded. */
export const AssetReport = createContext(() => {});

function useAsset(src) {
  const report = useContext(AssetReport);
  const [img, status] = useImage(src);
  useEffect(() => report(src, status), [report, src, status]);
  return img;
}

function common(layer, { editable, onSelect, onChange }) {
  return {
    id: layer.id,
    x: layer.left,
    y: layer.top,
    rotation: layer.angle ?? 0,
    scaleX: layer.scale ?? 1,
    scaleY: layer.scale ?? 1,
    opacity: layer.opacity ?? 1,
    globalCompositeOperation: layer.blend ?? "source-over",
    visible: !layer.hidden,
    draggable: editable,
    listening: editable,
    onMouseDown: () => onSelect?.(layer.id),
    onTap: () => onSelect?.(layer.id),
    onDragEnd: (e) => onChange?.(layer.id, readBack(e.target)),
    onTransformEnd: (e) => onChange?.(layer.id, readBack(e.target)),
  };
}

function TextLayer({ layer, nodeRef, ctx }) {
  const local = useRef(null);
  useLayoutEffect(() => {
    const n = local.current;
    n.offsetY(n.height() / 2);
  });
  return (
    <Text
      ref={(n) => { local.current = n; nodeRef(n); }}
      {...common(layer, ctx)}
      text={layer.text}
      width={layer.width}
      offsetX={layer.width / 2}
      fontFamily={FONT}
      fontSize={layer.fontSize}
      fill={layer.fill}
      align="center"
      lineHeight={1.16}
      shadowEnabled={!!layer.shadow}
      shadowColor="rgba(0,0,0,0.55)"
      shadowBlur={18}
      shadowOffset={{ x: 4, y: 6 }}
      onDblClick={(e) => ctx.onEditText?.(layer, e.target)}
      onDblTap={(e) => ctx.onEditText?.(layer, e.target)}
    />
  );
}

function PolaroidLayer({ layer, nodeRef, ctx }) {
  const photo = useAsset(layer.image);
  const imgRef = useRef(null);
  const { pad, side, height, captionTop, captionHeight } = polaroidBox();
  const crop = photo
    ? { x: (photo.width - Math.min(photo.width, photo.height)) / 2, y: (photo.height - Math.min(photo.width, photo.height)) / 2, width: Math.min(photo.width, photo.height), height: Math.min(photo.width, photo.height) }
    : undefined;
  useEffect(() => {
    const n = imgRef.current;
    if (!n || !photo) return;
    if (layer.saturation) n.cache();
    else n.clearCache();
    n.getLayer()?.batchDraw();
  }, [photo, layer.saturation]);
  return (
    <Group ref={nodeRef} {...common(layer, ctx)} offsetX={CARD / 2} offsetY={height / 2}>
      <Rect width={CARD} height={height} fill="#fbfaf6" shadowColor="rgba(0,0,0,0.45)" shadowBlur={28} shadowOffset={{ x: 6, y: 12 }} />
      {photo && (
        <KImage
          ref={imgRef}
          image={photo}
          crop={crop}
          x={pad}
          y={pad}
          width={side}
          height={side}
          filters={layer.saturation ? [Konva.Filters.HSL] : []}
          saturation={layer.saturation}
        />
      )}
      <Text x={pad} y={captionTop} width={side} height={captionHeight} text={layer.caption ?? ""} fontFamily={FONT} fontSize={CARD * 0.1} fill="#2b2622" align="center" verticalAlign="middle" />
    </Group>
  );
}

function StickerLayer({ layer, nodeRef, ctx }) {
  const img = useAsset(layer.src);
  if (!img) return null;
  return <KImage ref={nodeRef} {...common(layer, ctx)} image={img} width={400} height={400} offsetX={200} offsetY={200} />;
}

function VignetteLayer({ layer, nodeRef }) {
  return (
    <Rect
      ref={nodeRef}
      id={layer.id}
      width={SIZE}
      height={SIZE}
      listening={false}
      visible={!layer.hidden}
      opacity={layer.opacity ?? 1}
      globalCompositeOperation={layer.blend}
      fillRadialGradientStartPoint={{ x: SIZE / 2, y: SIZE / 2 }}
      fillRadialGradientStartRadius={SIZE * 0.25}
      fillRadialGradientEndPoint={{ x: SIZE / 2, y: SIZE / 2 }}
      fillRadialGradientEndRadius={SIZE * 0.75}
      fillRadialGradientColorStops={vignetteStops(layer.strength)}
    />
  );
}

const KINDS = { text: TextLayer, polaroid: PolaroidLayer, sticker: StickerLayer, vignette: VignetteLayer };

/** The whole picture: the mockup, then each layer in paint order. `size` is the stage's pixel size. */
export function SceneStage({ scene, size, stageRef, editable = false, selected = null, onSelect, onChange, onEditText }) {
  const background = useAsset(scene.background);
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
  const k = size / SIZE;
  return (
    <Stage ref={stageRef} width={size} height={size} scaleX={k} scaleY={k} onMouseDown={(e) => e.target === e.target.getStage() && onSelect?.(null)}>
      <Layer>
        {background && <KImage image={background} width={SIZE} height={SIZE} listening={false} onMouseDown={() => onSelect?.(null)} />}
        {scene.layers.map((layer) => {
          const Kind = KINDS[layer.type];
          return <Kind key={layer.id} layer={layer} ctx={ctx} nodeRef={(n) => (nodes.current[layer.id] = n)} />;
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
