import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { useState } from "react";
import { type Artwork, isInMedia, type MediaOwner, mediaLabel, pictureFor } from "../../../media";
import type { ListingDetail, TemplateMediaEntry, TemplateSummary } from "../../../types";
import { MAX_IMAGES, roomLeft, takenColours } from "../mediaEdits";
import { ColourPicker } from "./ColourPicker";
import { Card, PageBody } from "./ImagePage";
import { imageNames } from "./imageNames";
import type { ImagePageAddress } from "./phoneAddress";
import { PinnedScreen } from "./PinnedScreen";

/**
 * Adding an image from a mockup template on a phone (seller review): the template rendered with
 * the listing's design on the picked colour, the image page's colour picker, and Add to gallery,
 * which adds that one image. The image page's look, since the image page is where it leads.
 */
export function AddTemplatePage({
  detail,
  template,
  scene,
  listing,
  page,
  swatches,
  onAdd,
}: {
  detail: ListingDetail;
  template: TemplateSummary;
  scene: Artwork | null;
  listing: MediaOwner | null;
  /** Its address, whose back control closes it. */
  page: Pick<ImagePageAddress, "routed" | "close">;
  swatches: Readonly<Record<string, string>>;
  onAdd: (colour: string | null) => void;
}) {
  const coloured = template.kind === "colour-matrix";
  const colours = coloured ? detail.colors : [];
  const taken = takenColours(detail.media, template.name, null);
  // The first colour the gallery lacks: a template's colour in the gallery is that image's own.
  const [picked, setPicked] = useState(
    () => colours.find((colour) => !taken.includes(colour)) ?? colours[0] ?? null,
  );
  const colour = picked !== null && colours.includes(picked) ? picked : null;
  const entry: TemplateMediaEntry = { template: template.name, colour };
  const full = roomLeft(detail.media) === 0;
  const there = isInMedia(detail.media, template.name, colour);
  const blocked = full || there || (coloured && !colour);
  return (
    <PinnedScreen title="Add image" onClose={page.close} routed={page.routed} back="Images">
      <PageBody
        entry={entry}
        picture={pictureFor(entry, scene, "editor", listing)}
        name={imageNames([...detail.media, entry]).at(-1) ?? mediaLabel(entry)}
      >
        <Card title="Mockup template" aside={template.name}>
          {colours.length > 0 ? (
            <ColourPicker
              colours={colours}
              value={colour}
              taken={taken}
              swatches={swatches}
              onPick={setPicked}
            />
          ) : (
            <p className="hint m-0">
              {coloured ? "Pick colours on Variants first." : "One fixed photo, for every colour."}
            </p>
          )}
        </Card>
        {(full || there) && (
          <p className="hint m-0">
            {full
              ? `The gallery holds Etsy's ${MAX_IMAGES} images: remove one to add another.`
              : "This image is already in the gallery."}
          </p>
        )}
        <button
          type="button"
          className="btn btn-primary min-h-[44px]"
          disabled={blocked}
          onClick={() => onAdd(colour)}
        >
          <PlusIcon weight="bold" aria-hidden="true" />
          Add to gallery
        </button>
      </PageBody>
    </PinnedScreen>
  );
}
