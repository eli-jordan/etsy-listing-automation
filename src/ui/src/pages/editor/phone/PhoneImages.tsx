import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  type Artwork,
  isMockup,
  type MediaOwner,
  mediaLabel,
  pictureFor,
  templateEntries,
} from "../../../media";
import { PhoneSheet } from "../../../phone/PhoneSheet";
import type { ListingDetail, MediaEntry, TemplateSummary } from "../../../types";
import { imagesWithIssues } from "../entryLayers";
import { type TemplateActions, TemplateBody } from "../LocatorTemplate";
import * as edits from "../mediaEdits";
import type { ImagePageRoute } from "../useImageEditorRoute";
import { Card, ImagePage } from "./ImagePage";
import { ImagesList } from "./ImagesList";
import { imageKey, movedKey } from "./imageAddress";

/**
 * The Listing images tab on a phone (spec R8): the list, the add-media sheet, and the open
 * image's page. `ImagesTab` keeps the state and the edits; this lays them out.
 */

interface Props {
  detail: ListingDetail;
  scene: Artwork | null;
  listing: MediaOwner | null;
  layerCounts: Readonly<Record<string, number>>;
  status: string;
  /** The add-media panel, the desktop's locator. */
  locator: ReactNode;
  page: ImagePageRoute;
  routed: boolean;
  pageIndex: number | null;
  apply: (patch: Record<string, unknown> | null) => void;
  templates: readonly TemplateSummary[];
  templateActions: TemplateActions;
  /** Opens the Values sheet of an image that has values to change. */
  valuesOf: (entry: MediaEntry) => (() => void) | undefined;
  onPosition: (() => void) | undefined;
  /** Position mode's screen, over the page. */
  adjust: ReactNode;
}

export function PhoneImages({
  detail,
  scene,
  listing,
  layerCounts,
  status,
  locator,
  page,
  routed,
  pageIndex,
  apply,
  templates,
  templateActions,
  valuesOf,
  onPosition,
  adjust,
}: Props) {
  const [adding, setAdding] = useState(false);
  const entry = pageIndex === null ? undefined : detail.media[pageIndex];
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
          layers={<ValuesCard entry={entry} onValues={valuesOf(entry)} />}
          templateName={isMockup(entry) ? entry.template : null}
          template={
            <TemplateCard
              entry={entry}
              detail={detail}
              templates={templates}
              swatchTemplate={swatchTemplate}
              actions={templateActions}
            />
          }
          onPosition={onPosition}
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

/** Until PR 3 moves the Values sheet's content onto the page, a card that opens the sheet. */
function ValuesCard({
  entry,
  onValues,
}: {
  entry: MediaEntry;
  onValues: (() => void) | undefined;
}) {
  if (onValues === undefined) return null;
  return (
    <Card title="Layers">
      <button
        type="button"
        className="btn btn-secondary min-h-[44px] self-start"
        aria-label={`Values for ${mediaLabel(entry)}`}
        onClick={onValues}
      >
        Values
      </button>
    </Card>
  );
}

/** A colour-matrix template's colours and swatch switch, the locator's own (plan P9). */
function TemplateCard({
  entry,
  detail,
  templates,
  swatchTemplate,
  actions,
}: {
  entry: MediaEntry;
  detail: ListingDetail;
  templates: readonly TemplateSummary[];
  swatchTemplate: string | null;
  actions: TemplateActions;
}) {
  const summary = isMockup(entry) ? templates.find((t) => t.name === entry.template) : undefined;
  if (summary?.kind !== "colour-matrix") return null;
  return (
    <TemplateBody
      template={summary}
      detail={detail}
      inCount={templateEntries(detail.media, summary.name)}
      swatchTemplate={swatchTemplate}
      actions={actions}
    />
  );
}
