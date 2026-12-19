import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Sample } from "../../../api/samples";
import { Lightbox, type LightboxItem } from "../../../components/Lightbox";
import type { LayerEditor } from "../../../layers/editor/store";
import {
  type Artwork,
  isCanvas,
  isMockup,
  type MediaOwner,
  pictureFor,
  templateEntries,
} from "../../../media";
import { PhoneSheet } from "../../../phone/PhoneSheet";
import type { ListingDetail, MediaEntry, TemplateSummary } from "../../../types";
import { imagesWithIssues } from "../entryLayers";
import { type EditableImage, isEditable } from "../imageLayers";
import { type TemplateActions, TemplateBody } from "../LocatorTemplate";
import * as edits from "../mediaEdits";
import type { ImagePageEdits, ImagePageRoute } from "../useImageEditorRoute";
import { ImagePage } from "./ImagePage";
import { ImagesList } from "./ImagesList";
import { imageKey, movedKey } from "./imageAddress";
import { LayerBoxes } from "./LayerBoxes";
import { LayersCard } from "./LayersCard";
import { SampleCard } from "./SampleCard";
import { printedSample } from "./sampleFaces";

/**
 * The Listing images tab on a phone (spec R8): the list, the add-media sheet, and the open
 * image's page. `ImagesTab` keeps the state and the edits; this lays them out.
 */

interface Props {
  detail: ListingDetail;
  scene: Artwork | null;
  listing: MediaOwner | null;
  layerCounts: Readonly<Record<string, number>>;
  /** The gallery as the Lightbox shows it, one item per image. */
  items: LightboxItem[];
  status: string;
  /** The add-media panel, the desktop's locator. */
  locator: ReactNode;
  page: ImagePageRoute;
  routed: boolean;
  pageIndex: number | null;
  apply: (patch: Record<string, unknown> | null) => void;
  templates: readonly TemplateSummary[];
  templateActions: TemplateActions;
  /** A custom listing's samples, `null` until they load. */
  samples: readonly Sample[] | null | undefined;
  onUpdate: (patch: Record<string, unknown>) => void;
  onFlush: (() => void) | undefined;
  /** A saved listing's: what the page edits besides the gallery. */
  pageEdits: ImagePageEdits | undefined;
  onPosition: (() => void) | undefined;
  /** Position mode's screen, over the page. */
  adjust: ReactNode;
}

export function PhoneImages({
  detail,
  scene,
  listing,
  layerCounts,
  items,
  status,
  locator,
  page,
  routed,
  pageIndex,
  apply,
  templates,
  templateActions,
  samples,
  onUpdate,
  onFlush,
  pageEdits,
  onPosition,
  adjust,
}: Props) {
  const [adding, setAdding] = useState(false);
  // The open image's layer editor, which the Layers card opens and the picture's boxes move.
  const [editor, setEditor] = useState<LayerEditor | null>(null);
  // The image page's Full screen: the Lightbox at its image.
  const [shown, setShown] = useState<number | null>(null);
  const [actualSize, setActualSize] = useState(false);
  const entry = pageIndex === null ? undefined : detail.media[pageIndex];
  const layered = pageEdits !== undefined && entry !== undefined ? layeredImage(entry) : null;
  const close = useClosePage(page, page.key !== undefined && pageIndex === null);
  const swatchTemplate = detail.etsy.variation_images ?? null;
  return (
    <div className="flex flex-col gap-3">
      <PhoneSheet
        open={adding}
        title="Add media"
        onClose={() => setAdding(false)}
        className="[&_.locator]:p-0 [&_.locator]:[border:none] [&_.locator]:[background:transparent] [&_.locator\_\_title]:hidden [&_.locator\_\_list]:min-h-0 [&_.locator\_\_list]:overflow-visible [&_.loc-tmpl\_\_head]:min-h-[52px] [&_.loc-tmpl_.btn-like]:min-h-[40px] [&_.locator\_\_modes_.seg-opt]:min-h-[44px]"
      >
        {locator}
      </PhoneSheet>
      <ImagesList
        media={detail.media}
        scene={scene}
        listing={listing}
        swatchTemplate={swatchTemplate}
        layerCounts={layerCounts}
        printed={detail.media.map((media) => printedSample(detail, samples, media))}
        withIssues={imagesWithIssues(detail.issues)}
        onReorder={(from, to) => apply(edits.reorder(detail, from, to))}
        onOpen={(index) => page.open(imageKey(detail.media, index))}
        onAdd={() => setAdding(true)}
      />
      <p role="status" className="app__status">
        {status}
      </p>
      {pageIndex !== null && entry !== undefined && (
        <ImagePage
          media={detail.media}
          index={pageIndex}
          picture={pictureFor(entry, scene, "editor", listing)}
          routed={routed}
          back={page.fromSlideshow === true ? "Slideshow" : "Images"}
          onStep={(index) => page.open(imageKey(detail.media, index), true)}
          onClose={close}
          onReorder={(from, to) => {
            const patch = edits.reorder(detail, from, to);
            apply(patch);
            // A key by position follows the image to its new place.
            const key = patch === null ? undefined : movedKey(patch, entry);
            if (key !== undefined && key !== page.key) page.open(key, true);
          }}
          onRemove={(index) => {
            apply(edits.removeAt(detail, index));
            close();
          }}
          onFullScreen={() => setShown(pageIndex)}
          overlay={
            layered !== null &&
            editor !== null && <LayerBoxes detail={detail} entry={layered} editor={editor} />
          }
          sample={
            pageEdits !== undefined &&
            detail.kind === "custom" &&
            isMockup(entry) && (
              <SampleCard
                detail={detail}
                entry={entry}
                samples={samples ?? null}
                save={pageEdits.save}
                onUpdate={onUpdate}
                onFlush={() => onFlush?.()}
                onPrefer={pageEdits.prefer}
              />
            )
          }
          layers={
            layered !== null &&
            pageEdits !== undefined && (
              <LayersCard
                key={layered.id}
                detail={detail}
                entry={layered}
                onSaved={pageEdits.onSaved}
                onEditor={setEditor}
                galleryConflict={pageEdits.galleryConflict}
              />
            )
          }
          templateName={isMockup(entry) ? entry.template : null}
          template={(position) => (
            <TemplateCard
              entry={entry}
              detail={detail}
              templates={templates}
              swatchTemplate={swatchTemplate}
              actions={templateActions}
              position={position}
            />
          )}
          onPosition={onPosition}
        />
      )}
      {shown !== null && items[shown] !== undefined && (
        <Lightbox
          items={items}
          index={shown}
          actualSize={actualSize}
          onActualSizeChange={setActualSize}
          onIndexChange={setShown}
          onClose={() => setShown(null)}
        />
      )}
      {adjust}
    </div>
  );
}

/**
 * Closes the image's page once, however it closes: Images, Remove, or (when `gone`) its image
 * leaving the gallery another way, such as its colour chip. A closed page leaves no address.
 */
function useClosePage(page: ImagePageRoute, gone: boolean): () => void {
  const closed = useRef<string | undefined>(undefined);
  const close = () => {
    if (page.key === undefined || closed.current === page.key) return;
    closed.current = page.key;
    page.close();
  };
  useEffect(() => {
    if (page.key === undefined) closed.current = undefined;
    else if (gone && closed.current !== page.key) {
      closed.current = page.key;
      page.close();
    }
  });
  return close;
}

/** A saved image with layers, whose values the Layers card edits: a canvas always has them. */
function layeredImage(entry: MediaEntry): EditableImage | null {
  if (!isEditable(entry)) return null;
  return isCanvas(entry) || typeof entry.layers === "string" ? entry : null;
}

/** A colour-matrix template's colours and swatch switch, the locator's own (plan P9). */
function TemplateCard({
  entry,
  detail,
  templates,
  swatchTemplate,
  actions,
  position,
}: {
  entry: MediaEntry;
  detail: ListingDetail;
  templates: readonly TemplateSummary[];
  swatchTemplate: string | null;
  actions: TemplateActions;
  position: ReactNode;
}) {
  const summary = isMockup(entry) ? templates.find((t) => t.name === entry.template) : undefined;
  if (summary?.kind !== "colour-matrix") return position;
  return (
    <TemplateBody
      phone={{ position }}
      template={summary}
      detail={detail}
      inCount={templateEntries(detail.media, summary.name)}
      swatchTemplate={swatchTemplate}
      actions={actions}
    />
  );
}
