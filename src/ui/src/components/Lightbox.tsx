import { useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useCheckedPicture } from "../hooks/useCheckedPicture";
import { useCarousel } from "../phone/useCarousel";
import { useIsPhone } from "../phone/usePhone";
import { useSheetDrag } from "../phone/useSheetDrag";

/** Has a 1:1 view: at fit-to-screen the browser's downsampling hides the
 * resampling artefacts calibration looks for. */

export interface LightboxItem {
  id: string;
  label: string;
  url: string;
  kind?: "image" | "video";
}

interface Props {
  items: LightboxItem[];
  index: number;
  actualSize: boolean;
  onActualSizeChange: (actual: boolean) => void;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}

export function Lightbox({
  items,
  index,
  actualSize,
  onActualSizeChange,
  onIndexChange,
  onClose,
}: Props) {
  const item = items[index];
  const closeRef = useRef<HTMLButtonElement>(null);

  const step = useCallback(
    (delta: number) => {
      if (items.length < 2) return;
      onIndexChange((index + delta + items.length) % items.length);
    },
    [index, items.length, onIndexChange],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight") step(1);
      else if (event.key === "ArrowLeft") step(-1);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, step]);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  const isPhone = useIsPhone();
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const fingerPans = actualSize;
  const swipesEnabled = isPhone && !fingerPans;
  const track = useCarousel(stage, {
    count: items.length,
    index,
    enabled: swipesEnabled,
    onIndexChange,
  });
  useSheetDrag(root, { moves: stage, fade: true, enabled: !fingerPans, onDismiss: onClose });
  usePreloadNeighbours(items, index);

  if (!item) return null;

  const slides: { at: SlidePlace; position: number }[] = [{ at: "current", position: index }];
  if (swipesEnabled && index > 0) slides.unshift({ at: "previous", position: index - 1 });
  if (swipesEnabled && index < items.length - 1) slides.push({ at: "next", position: index + 1 });

  const box = (
    <div
      ref={root}
      className="lightbox phone:z-70"
      role="dialog"
      aria-modal="true"
      aria-label={`${item.label}, preview ${index + 1} of ${items.length}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex items-center gap-2 py-2 px-3 text-bg font-body text-sm phone:flex-wrap phone:gap-y-1 phone:pt-[calc(var(--space-2)+env(safe-area-inset-top,_0px))] phone-landscape:p-[var(--space-1)_max(var(--space-3),_env(safe-area-inset-right,_0px))_var(--space-1)_max(var(--space-3),_env(safe-area-inset-left,_0px))]">
        <span className="font-semibold">{item.label}</span>
        {items.length > 1 && (
          <span className="lightbox__count">{`${index + 1} / ${items.length}`}</span>
        )}
        <div className="lightbox__actions phone:[&_button]:min-w-[40px] phone:[&_button]:min-h-[40px]">
          {items.length > 1 && (
            <>
              <button type="button" onClick={() => step(-1)} aria-label="Previous preview">
                ←
              </button>
              <button type="button" onClick={() => step(1)} aria-label="Next preview">
                →
              </button>
            </>
          )}
          <button
            type="button"
            className={actualSize ? "seg-opt seg-opt--on" : "seg-opt"}
            aria-pressed={actualSize}
            onClick={() => onActualSizeChange(!actualSize)}
          >
            1:1
          </button>
          <button type="button" ref={closeRef} onClick={onClose}>
            Close ✕
          </button>
        </div>
      </div>

      <div
        ref={stage}
        className={`lightbox__stage ${actualSize ? "lightbox__stage--actual" : ""} phone-landscape:p-[0_max(var(--space-3),env(safe-area-inset-right,0px))_max(var(--space-2),env(safe-area-inset-bottom,0px))_max(var(--space-3),env(safe-area-inset-left,0px))]`}
      >
        {swipesEnabled ? (
          <div ref={track} className="lightbox__track">
            {slides.map(({ at, position }) => {
              const slide = items[position] as LightboxItem;
              return (
                <div
                  key={slide.id}
                  className={`lightbox__slide lightbox__slide--${at}`}
                  aria-hidden={at === "current" ? undefined : true}
                  inert={at !== "current"}
                >
                  <Picture item={slide} />
                </div>
              );
            })}
          </div>
        ) : (
          <Picture key={item.id} item={item} />
        )}
      </div>
    </div>
  );
  return isPhone ? createPortal(box, document.body) : box;
}

type SlidePlace = "previous" | "current" | "next";

function Picture({ item }: { item: LightboxItem }) {
  const url = useCheckedPicture(item.url);
  return item.kind === "video" ? (
    <video
      src={item.url}
      aria-label={item.label}
      className="lightbox__image"
      controls
      playsInline
      preload="metadata"
    />
  ) : (
    <img src={url} alt={item.label} className="lightbox__image" />
  );
}

const PRELOAD_REACH = 2;

/** The browser cache serves these to the `<img>`; the elements are kept so it holds them. */
function usePreloadNeighbours(items: readonly LightboxItem[], index: number) {
  const loaded = useRef(new Map<string, HTMLImageElement>());
  useEffect(() => {
    if (items.length < 2) return;
    for (let delta = -PRELOAD_REACH; delta <= PRELOAD_REACH; delta += 1) {
      if (delta === 0) continue;
      const item = items[(((index + delta) % items.length) + items.length) % items.length];
      if (item === undefined || item.kind === "video" || loaded.current.has(item.url)) continue;
      const image = new Image();
      image.decoding = "async";
      image.src = item.url;
      // The visible <img> reports a failure.
      image.decode().catch(() => {});
      loaded.current.set(item.url, image);
    }
  }, [items, index]);
}
