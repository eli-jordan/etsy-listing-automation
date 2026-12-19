import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { CornersOutIcon } from "@phosphor-icons/react/dist/csr/CornersOut";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { type ReactNode, useId } from "react";
import { MutedClip } from "../../../components/MutedClip";
import { ErrorText } from "../../../components/ui/ErrorText";
import { IconButton } from "../../../components/ui/IconButton";
import { BackLink } from "../../../components/ui/PageHead";
import { useLayersShown } from "../../../hooks/useLayersShown";
import { mediaKind, mediaLabel } from "../../../media";
import { PANEL } from "../../../phone/GlassDetail";
import { PhoneScreen } from "../../../phone/PhoneScreen";
import type { MediaEntry } from "../../../types";
import { canReorder } from "../mediaEdits";
import { imageNames } from "./imageNames";

/**
 * One gallery image's own page on a phone (interactions.md, *Image page*; plan P6): the
 * picture, then cards: Place in the gallery, then the Sample, Layers and Mockup template cards
 * the Images tab passes, then Full screen (the Lightbox at this image) and Remove image.
 */

interface Props {
  media: readonly MediaEntry[];
  index: number;
  picture: string;
  /** Has an address of its own (`/listings/:name/images/:key`), so Back is the router's. */
  routed: boolean;
  /** What the back control returns to: the images list, or the slideshow (plan P8). */
  back: "Images" | "Slideshow";
  onStep: (index: number) => void;
  onClose: () => void;
  onReorder: (from: number, to: number) => void;
  onRemove: (index: number) => void;
  /** Opens the Lightbox at this image. */
  onFullScreen: () => void;
  /** Over the picture: the boxes that select and move its layers. */
  overlay: ReactNode;
  /** A custom listing's Sample card. */
  sample: ReactNode;
  /** The Layers card, for an image with layers. */
  layers: ReactNode;
  /** The Mockup template card's controls, for a mockup, given its Design position button. */
  template: (position: ReactNode) => ReactNode;
  templateName: string | null;
  /** Opens Position mode on this image's template. */
  onPosition: (() => void) | undefined;
}

export function ImagePage({
  media,
  index,
  picture,
  routed,
  back,
  onStep,
  onClose,
  onReorder,
  onRemove,
  onFullScreen,
  overlay,
  sample,
  layers,
  template,
  templateName,
  onPosition,
}: Props) {
  const entry = media[index] as MediaEntry;
  const name = imageNames(media)[index] ?? mediaLabel(entry);
  const count = media.length;
  return (
    <ImageScreen
      title={`Image ${index + 1} of ${count}`}
      onClose={onClose}
      routed={routed}
      back={back}
      actions={
        <>
          <IconButton
            label="Previous image"
            disabled={index === 0}
            onClick={() => onStep(index - 1)}
          >
            <CaretLeftIcon aria-hidden="true" />
          </IconButton>
          <IconButton
            label="Next image"
            disabled={index === count - 1}
            onClick={() => onStep(index + 1)}
          >
            <CaretRightIcon aria-hidden="true" />
          </IconButton>
        </>
      }
    >
      <PageBody entry={entry} picture={picture} overlay={overlay} name={name}>
        <Card title="Place in the gallery">
          <Place media={media} index={index} onReorder={onReorder} />
        </Card>
        {sample}
        {layers}
        {templateName !== null && (
          <Card title="Mockup template" aside={templateName}>
            {template(
              onPosition === undefined ? null : (
                <button
                  type="button"
                  className="btn btn-secondary min-h-[44px]"
                  onClick={onPosition}
                >
                  <CornersOutIcon aria-hidden="true" />
                  Design position
                </button>
              ),
            )}
          </Card>
        )}
        <div className="grid grid-cols-2 gap-3">
          <button type="button" className="btn btn-secondary min-h-[44px]" onClick={onFullScreen}>
            <EyeIcon aria-hidden="true" />
            Full screen
          </button>
          <button
            type="button"
            className="btn btn-secondary min-h-[44px] text-danger-700"
            onClick={() => onRemove(index)}
          >
            <TrashIcon aria-hidden="true" />
            Remove image
          </button>
        </div>
      </PageBody>
    </ImageScreen>
  );
}

/** An image screen's frame and head: the image page's, and the add screen's that leads to it. */
export function ImageScreen({
  title,
  onClose,
  routed,
  back,
  actions,
  children,
}: {
  title: string;
  onClose: () => void;
  routed: boolean;
  back: Props["back"];
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <PhoneScreen
      title={title}
      onClose={onClose}
      done={false}
      routed={routed}
      back={<BackLink crumb={{ label: back, onClick: onClose }} />}
      actions={actions}
    >
      {children}
    </PhoneScreen>
  );
}

/** An image screen's scrolling body: the large picture on top, its name, then the cards. The add
 * screen shares it, so it looks like the image page it leads to. */
export function PageBody({
  entry,
  picture,
  overlay = null,
  name,
  children,
}: {
  entry: MediaEntry;
  picture: string;
  overlay?: ReactNode;
  name: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <Picture entry={entry} picture={picture} overlay={overlay} />
      <div className="flex flex-col gap-3 p-3 pb-[calc(var(--space-6)+env(safe-area-inset-bottom,0px))]">
        <h3 className="m-0 font-body text-lg font-semibold">{name}</h3>
        {children}
      </div>
    </div>
  );
}

/** A raised card of the page, a region named by its title. */
export function Card({
  title,
  aside,
  className = "",
  children,
}: {
  title: string;
  aside?: string;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={`${PANEL} ${className}`} aria-labelledby={id}>
      <h4 className="m-0 flex items-baseline gap-2 font-heading text-md">
        <span id={id}>{title}</span>
        {aside !== undefined && (
          <span className="min-w-0 truncate font-body text-sm font-normal text-ink-soft">
            {aside}
          </span>
        )}
      </h4>
      {children}
    </section>
  );
}

function Picture({
  entry,
  picture,
  overlay,
}: {
  entry: MediaEntry;
  picture: string;
  overlay: ReactNode;
}) {
  const { src, failed } = useLayersShown(picture);
  const label = mediaLabel(entry);
  return (
    <div className="bg-neutral-100 [&_img]:block [&_img]:aspect-square [&_img]:w-full [&_img]:object-contain [&>video]:block [&>video]:w-full">
      {mediaKind(entry) === "video" ? (
        <MutedClip src={picture} label={label} />
      ) : (
        <div className="relative">
          <img src={src} alt={label} decoding="async" />
          {overlay}
        </div>
      )}
      {failed && <ErrorText className="p-2">Layers failed to render</ErrorText>}
    </div>
  );
}

/** The place one step away, stepping over the featured video, which keeps second place. */
function stepTo(media: readonly MediaEntry[], index: number, step: -1 | 1): number {
  const to = index + step;
  const over = media[to];
  return to === 1 && over !== undefined && mediaKind(over) === "video" ? to + step : to;
}

function Place({
  media,
  index,
  onReorder,
}: {
  media: readonly MediaEntry[];
  index: number;
  onReorder: (from: number, to: number) => void;
}) {
  const video = mediaKind(media[index] as MediaEntry) === "video";
  const move = (to: number) =>
    to >= 0 && to < media.length && canReorder(media, index, to)
      ? () => onReorder(index, to)
      : undefined;
  const earlier = move(stepTo(media, index, -1));
  const later = move(stepTo(media, index, 1));
  const first = index === 0 ? undefined : move(0);
  return video && index === 1 ? (
    <p className="hint m-0">Etsy shows a listing&rsquo;s video second, so it stays in that place</p>
  ) : (
    <div className="flex items-center gap-2">
      <IconButton label="Move earlier" disabled={earlier === undefined} onClick={earlier}>
        <ArrowLeftIcon aria-hidden="true" />
      </IconButton>
      <span className="min-w-0 flex-1 text-center text-md font-semibold">
        {index === 0 ? "1 · Etsy thumbnail" : `${index + 1} of ${media.length}`}
      </span>
      <IconButton label="Move later" disabled={later === undefined} onClick={later}>
        <ArrowRightIcon aria-hidden="true" />
      </IconButton>
      {!video && (
        <button
          type="button"
          className="btn btn-secondary min-h-[44px]"
          disabled={first === undefined}
          onClick={first}
        >
          Make thumbnail
        </button>
      )}
    </div>
  );
}
