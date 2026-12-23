import { type CSSProperties, useRef, useSyncExternalStore } from "react";
import { graphicComponentDefinitionsQuery } from "../../../api/queries";
import type { Copy } from "../../../layers/core/types";
import type { LayerEditor } from "../../../layers/editor/store";
import { useDragMove } from "../../../phone/useDragMove";
import { useData } from "../../../shell/query";
import type { ListingDetail } from "../../../types";
import type { EditableImage } from "../entryLayers";
import { copiesOf } from "../imageLayers";
import { componentsOf, useLayerContext } from "../imageReads";

/**
 * A box over each of the image's component copies on the page's picture (interactions.md,
 * *Image page*): a tap selects the copy, which the Layers card marks, and a drag moves it,
 * committing x/y on release through the editor, which saves it. Only copies have a size the
 * layer model knows (their component's, scaled), so a free text or picture layer has no box
 * here: the phone moves copies only (plan, PR 3).
 *
 * The boxes sit in the picture's square stage, over the part of it the photo fills. A tap or a
 * swipe beside them is the picture's: it opens the slideshow or pages the gallery.
 */
export function LayerBoxes({
  detail,
  entry,
  editor,
}: {
  detail: ListingDetail;
  entry: EditableImage;
  editor: LayerEditor;
}) {
  const { layers, selection } = useSyncExternalStore(editor.subscribe, editor.snapshot);
  const image = useLayerContext(detail, entry.id).data?.context.image;
  const components = useData({ ...graphicComponentDefinitionsQuery, select: componentsOf }).data;
  const photo = useRef<HTMLDivElement>(null);
  const width = image?.width ?? 0;
  const height = image?.height ?? 0;
  const move = useDragMove({
    area: () => photo.current,
    onDrop: (id, dx, dy) => {
      const copy = layers.find((layer) => layer.id === id) as Copy | undefined;
      if (copy === undefined) return;
      editor.select([id]);
      editor.change({
        [id]: { x: Math.round(copy.x + dx * width), y: Math.round(copy.y + dy * height) },
      });
    },
  });
  if (width <= 0 || height <= 0 || components === undefined) return null;
  const copies = copiesOf(
    layers.filter((layer): layer is Copy => layer.type === "component" && layer.visible !== false),
    components,
  );
  return (
    <div ref={photo} className="absolute" style={filled(width, height)}>
      {copies.map(({ copy, component, title }) => {
        const scale = copy.scale ?? 1;
        const [w, h] = component.size;
        const handle = move.handle(copy.id, copy.locked !== true);
        const selected = selection.includes(copy.id);
        return (
          <button
            key={copy.id}
            type="button"
            aria-label={title}
            aria-pressed={selected}
            {...handle}
            // The box's own drag, not the picture's swipe to the next image.
            data-swipe-ignore
            className={[
              "absolute cursor-grab rounded-sm border-0 bg-transparent p-0",
              selected
                ? "outline-2 outline-offset-0 outline-accent"
                : "outline-1 outline-white/70 outline-dashed",
            ].join(" ")}
            style={{
              ...("style" in handle ? handle.style : {}),
              left: percent((copy.x - (w * scale) / 2) / width),
              top: percent((copy.y - (h * scale) / 2) / height),
              width: percent((w * scale) / width),
              height: percent((h * scale) / height),
              rotate: `${copy.rotation ?? 0}deg`,
            }}
            onClick={() => editor.select([copy.id])}
          />
        );
      })}
    </div>
  );
}

const percent = (share: number) => `${share * 100}%`;

/** Where a `width`×`height` photo lands in a square stage it is contained in. */
function filled(width: number, height: number): CSSProperties {
  const w = Math.min(1, width / height);
  const h = Math.min(1, height / width);
  return {
    left: percent((1 - w) / 2),
    top: percent((1 - h) / 2),
    width: percent(w),
    height: percent(h),
  };
}
