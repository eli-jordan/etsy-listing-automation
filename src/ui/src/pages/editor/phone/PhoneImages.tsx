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
  suppliesSwatch,
  templateEntries,
} from "../../../media";
import { PhoneSheet } from "../../../phone/PhoneSheet";
import type { ListingDetail, MediaEntry, TemplateSummary } from "../../../types";
import { imagesWithIssues } from "../entryLayers";
import { type EditableImage, isEditable } from "../imageLayers";
import { type TemplateActions, TemplateBody } from "../LocatorTemplate";
import { useShirtColours } from "../shirtColours";
import * as edits from "../mediaEdits";
import type { ImagePageEdits, ImagePageRoute } from "../useImageEditorRoute";
import { type Adjusting, ImagePage } from "./ImagePage";
import { ImagesList } from "./ImagesList";
import { AddTemplatePage } from "./AddTemplatePage";
import { ColourPicker } from "./ColourPicker";
import { addedTemplate, addKey, imageKey } from "./imageAddress";
import { LOCATOR_SHEET } from "./locatorSheet";
import { LayerBoxes } from "./LayerBoxes";
import { LayersCard } from "./LayersCard";
import { SampleCard } from "./SampleCard";
import { printedSample } from "./sampleFaces";
import { SwatchEntry } from "./SwatchEntry";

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
  /** The add-media panel, the desktop's locator, a template picked in it opening the add screen. */
  locator: (onPickTemplate: (template: string) => void) => ReactNode;
  page: ImagePageRoute;
  routed: boolean;
  pageIndex: number | null;
  apply: (patch: Record<string, unknown> | null) => void;
  templates: readonly TemplateSummary[];
  templateActions: TemplateActions;
  /** Makes a template the swatch template, the swatch picker's tap. */
  onChooseSwatch: (template: string) => void;
  onTurnOffSwatches: () => void;
  /** Adds one image of a template in a colour, the add screen's Add to gallery. */
  onAddEntry: (template: string, colour: string | null) => void;
  /** A custom listing's samples, `null` until they load. */
  samples: readonly Sample[] | null | undefined;
  onUpdate: (patch: Record<string, unknown>) => void;
  onFlush: (() => void) | undefined;
  /** A saved listing's: what the page edits besides the gallery. */
  pageEdits: ImagePageEdits | undefined;
  /** The open image's Adjust position, for a mockup whose design can be positioned. */
  adjusting: Adjusting | null;
}

export type { Adjusting };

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
  onChooseSwatch,
  onTurnOffSwatches,
  onAddEntry,
  samples,
  onUpdate,
  onFlush,
  pageEdits,
  adjusting,
}: Props) {
  const [adding, setAdding] = useState(false);
  // The open image's layer editor, which the Layers card opens and the picture's boxes move.
  const [editor, setEditor] = useState<LayerEditor | null>(null);
  // The image page's picture tapped: the Lightbox at its image.
  const [shown, setShown] = useState<number | null>(null);
  const [actualSize, setActualSize] = useState(false);
  const entry = pageIndex === null ? undefined : detail.media[pageIndex];
  const layered = pageEdits !== undefined && entry !== undefined ? layeredImage(entry) : null;
  const added = addedTemplate(page.key);
  const addFrom = templates.find((template) => template.name === added);
  const close = useClosePage(page, page.key !== undefined && pageIndex === null && added === null);
  const swatchTemplate = detail.etsy.variation_images ?? null;
  const { swatches } = useShirtColours(detail.garment_profile, detail.colors);
  return (
    <div className="flex flex-col gap-3">
      <PhoneSheet
        open={adding}
        title="Add media"
        onClose={() => setAdding(false)}
        className={LOCATOR_SHEET}
      >
        {locator((template) => {
          // The sheet closes as the add screen opens over the list (sheetHistory.ts).
          setAdding(false);
          page.open(addKey(template));
        })}
      </PhoneSheet>
      <ImagesList
        media={detail.media}
        scene={scene}
        listing={listing}
        swatchTemplate={swatchTemplate}
        swatches={
          <SwatchEntry
            detail={detail}
            templates={templates}
            onChoose={onChooseSwatch}
            onTurnOff={onTurnOffSwatches}
          />
        }
        layerCounts={layerCounts}
        printed={detail.media.map((media) => printedSample(detail, samples, media))}
        withIssues={imagesWithIssues(detail.issues)}
        onReorder={(from, to) => apply(edits.reorder(detail, from, to))}
        onOpen={(index) => page.open(imageKey(detail.media, index))}
        onRemove={(index) => apply(edits.removeAt(detail, index))}
        onAdd={() => setAdding(true)}
      />
      <p role="status" className="app__status">
        {status}
      </p>
      {addFrom !== undefined && (
        <AddTemplatePage
          key={addFrom.name}
          detail={detail}
          template={addFrom}
          scene={scene}
          listing={listing}
          routed={routed}
          swatches={swatches}
          onClose={close}
          onAdd={(colour) => {
            const at = detail.media.length;
            onAddEntry(addFrom.name, colour);
            // The new image's page, in place of the add screen: its Back goes to the list.
            page.open(`@${at + 1}`, true);
          }}
        />
      )}
      {pageIndex !== null && entry !== undefined && (
        <ImagePage
          media={detail.media}
          index={pageIndex}
          picture={pictureFor(entry, scene, "editor", listing)}
          routed={routed}
          back={page.fromSlideshow === true ? "Slideshow" : "Images"}
          onStep={(index) => page.open(imageKey(detail.media, index), true)}
          onClose={close}
          onRemove={(index) => {
            apply(edits.removeAt(detail, index));
            close();
          }}
          onSlideshow={() => setShown(pageIndex)}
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
              swatches={swatches}
              position={position}
              onRecolour={(colour) => apply(edits.recolour(detail, pageIndex, colour))}
            />
          )}
          adjusting={adjusting}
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
    </div>
  );
}

/**
 * Closes the image's page once, however it closes: Images, Remove, or (when `gone`) its image
 * leaving the gallery another way, such as an undo. A closed page leaves no address.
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

/** A colour-matrix template's card, the locator's own (plan P9), with this image's colour picker
 * in place of its chips: locked on a swatch photo, which stays its colour. */
function TemplateCard({
  entry,
  detail,
  templates,
  swatchTemplate,
  actions,
  swatches,
  position,
  onRecolour,
}: {
  entry: MediaEntry;
  detail: ListingDetail;
  templates: readonly TemplateSummary[];
  swatchTemplate: string | null;
  actions: TemplateActions;
  swatches: Readonly<Record<string, string>>;
  position: ReactNode;
  onRecolour: (colour: string) => void;
}) {
  const summary = isMockup(entry) ? templates.find((t) => t.name === entry.template) : undefined;
  if (summary?.kind !== "colour-matrix" || !isMockup(entry)) return position;
  const colour = entry.colour ?? null;
  return (
    <TemplateBody
      phone={{
        position,
        picker: (
          <ColourPicker
            colours={detail.colors}
            value={colour}
            locked={suppliesSwatch(entry, swatchTemplate)}
            taken={edits.takenColours(detail.media, summary.name, colour)}
            swatches={swatches}
            onPick={onRecolour}
          />
        ),
      }}
      template={summary}
      detail={detail}
      inCount={templateEntries(detail.media, summary.name)}
      swatchTemplate={swatchTemplate}
      actions={actions}
    />
  );
}
