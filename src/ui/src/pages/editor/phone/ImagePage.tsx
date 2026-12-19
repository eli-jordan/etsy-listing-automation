import { CornersOutIcon } from "@phosphor-icons/react/dist/csr/CornersOut";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { type MouseEvent, type ReactNode, useId, useMemo, useRef } from "react";
import { ActionLink } from "../../../components/ActionLink";
import { MutedClip } from "../../../components/MutedClip";
import { ErrorText } from "../../../components/ui/ErrorText";
import { useLayersShown } from "../../../hooks/useLayersShown";
import { mediaKind, mediaLabel } from "../../../media";
import { PANEL } from "../../../phone/GlassDetail";
import { usePager } from "../../../phone/usePager";
import type { MediaEntry } from "../../../types";
import { imageNames } from "./imageNames";
import { PinnedScreen } from "./PinnedScreen";

/**
 * One gallery image's own page on a phone (interactions.md, *Image page*; plan P6): the
 * picture, which a sideways swipe pages through the gallery and a tap opens in the slideshow (the
 * Lightbox at this image), then the Sample, Layers and Mockup template cards the Images tab
 * passes. The head's ⋯ removes the image; the list reorders it.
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
  onRemove: (index: number) => void;
  /** Opens the Lightbox at this image. */
  onSlideshow: () => void;
  /** Over the picture: the boxes that select and move its layers. */
  overlay: ReactNode;
  /** A custom listing's Sample card. */
  sample: ReactNode;
  /** The Layers card, for an image with layers. */
  layers: ReactNode;
  /** The Mockup template card's controls, for a mockup, given its Adjust position button. */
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
  onRemove,
  onSlideshow,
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
    <PinnedScreen
      title={`Image ${index + 1} of ${count}`}
      back={back}
      onClose={onClose}
      routed={routed}
      more={
        <ActionLink
          tone="danger"
          icon={<TrashIcon aria-hidden="true" />}
          onClick={() => onRemove(index)}
        >
          Remove image
        </ActionLink>
      }
      moreTitle={name}
    >
      <PageBody
        entry={entry}
        picture={picture}
        overlay={overlay}
        name={name}
        paging={{ count, at: index, onStep, onOpen: onSlideshow }}
      >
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
                  Adjust position
                </button>
              ),
            )}
          </Card>
        )}
      </PageBody>
    </PinnedScreen>
  );
}

/** Swiping the picture through the gallery, and tapping it open. */
interface Paging {
  count: number;
  at: number;
  onStep: (index: number) => void;
  onOpen: () => void;
}

/** An image screen's scrolling body: the large picture on top, its name, then the cards. The add
 * screen shares it, so it looks like the image page it leads to. */
export function PageBody({
  entry,
  picture,
  overlay = null,
  name,
  paging,
  children,
}: {
  entry: MediaEntry;
  picture: string;
  overlay?: ReactNode;
  name: string;
  paging?: Paging;
  children: ReactNode;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <Picture entry={entry} picture={picture} overlay={overlay} name={name} paging={paging} />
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

const NO_PAGING: Paging = { count: 1, at: 0, onStep: () => undefined, onOpen: () => undefined };

/** The picture. Given `paging`, a sideways swipe off a layer box steps to the neighbouring image
 * (`usePager`, as the listing's hero does) and a tap on it, but not on a box over it, opens the
 * slideshow; the boxes keep their own taps and drags. */
function Picture({
  entry,
  picture,
  overlay,
  name,
  paging,
}: {
  entry: MediaEntry;
  picture: string;
  overlay: ReactNode;
  name: string;
  paging: Paging | undefined;
}) {
  const { src, failed } = useLayersShown(picture);
  const zone = useRef<HTMLDivElement>(null);
  const { count, at, onStep, onOpen } = paging ?? NO_PAGING;
  const positions = useMemo(() => Array.from({ length: count }, (_, index) => index), [count]);
  usePager(zone, {
    items: positions,
    current: at,
    onPick: onStep,
    enabled: paging !== undefined,
    waitForPictures: true,
  });
  const open = (event: MouseEvent) => {
    // A box over the picture is a control of its own.
    if (event.target instanceof Element && event.target.closest("button") !== null) return;
    onOpen();
  };
  const picked = paging === undefined ? undefined : open;
  return (
    <div className="bg-neutral-100 [&_img]:block [&_img]:aspect-square [&_img]:w-full [&_img]:object-contain [&_video]:block [&_video]:w-full">
      <div
        ref={zone}
        className={`relative ${paging === undefined ? "" : "cursor-zoom-in"}`.trimEnd()}
        onClick={picked}
      >
        {mediaKind(entry) === "video" ? (
          <MutedClip src={picture} label={name} />
        ) : (
          <img src={src} alt={name} decoding="async" draggable={false} />
        )}
        {overlay}
      </div>
      {paging !== undefined && (
        <button type="button" className="sr-only" onClick={onOpen}>
          {`Open ${name} in the slideshow`}
        </button>
      )}
      {failed && <ErrorText className="p-2">Layers failed to render</ErrorText>}
    </div>
  );
}
