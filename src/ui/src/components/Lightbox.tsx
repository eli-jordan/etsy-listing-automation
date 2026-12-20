import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCheckedPicture } from "../hooks/useCheckedPicture";
import { LAYERS_FAILED, useLayersShown } from "../hooks/useLayersShown";
import { useCarousel } from "../phone/useCarousel";
import { useIsPhone } from "../phone/usePhone";
import { useSheetDrag } from "../phone/useSheetDrag";
import { store, stored } from "../stored";
import { useWait } from "../telemetry/waits";
import { ErrorText } from "./ui/ErrorText";

/** Has a 1:1 view: at fit-to-screen the browser's downsampling hides the
 * resampling artefacts calibration looks for. */

export interface LightboxItem {
  id: string;
  label: string;
  url: string;
  /** Full-resolution URL shown when the user toggles 1:1 mode; defaults to `url`. */
  fullUrl?: string;
  /** Already-cached tile preview shown behind the image until it finishes decoding. */
  placeholderUrl?: string;
  kind?: "image" | "video";
  /** A bare design, transparent round its ink: drawn on a white or dark grey ground, the
   * seller's choice, as neither suits every design. */
  transparent?: boolean;
}

interface Props {
  items: LightboxItem[];
  index: number;
  actualSize: boolean;
  onActualSizeChange: (actual: boolean) => void;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  /** Opens the picture at `index` for editing (plan P8). Without it there is no Edit. */
  onEdit?: (index: number) => void;
  /** Whether a picture can be edited; every one but a video when not given. */
  editable?: (item: LightboxItem) => boolean;
}

export function Lightbox({
  items,
  index,
  actualSize,
  onActualSizeChange,
  onIndexChange,
  onClose,
  onEdit,
  editable,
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

  const [ground, setGround] = useState<Ground>(storedGround);
  const chooseGround = (choice: Ground) => {
    setGround(choice);
    store(GROUND_KEY, choice);
  };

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

  const [, setReadyTick] = useState(0);
  const markReady = useCallback((url: string) => {
    if (rememberDecoded(url)) setReadyTick((tick) => tick + 1);
  }, []);
  const currentReady =
    item === undefined || item.kind === "video" || DECODED_URLS.has(itemUrl(item, actualSize));
  usePreloadNeighbours({
    items,
    index,
    actualSize,
    swipesEnabled,
    waitForCurrent: swipesEnabled && !currentReady,
    onDecoded: markReady,
  });

  if (!item) return null;

  const slides: { at: SlidePlace; position: number }[] = [{ at: "current", position: index }];
  if (swipesEnabled && index > 0) slides.unshift({ at: "previous", position: index - 1 });
  if (swipesEnabled && index < items.length - 1) slides.push({ at: "next", position: index + 1 });

  // Solid on a phone: the page under a full-screen slideshow should not show through it.
  const box = (
    <div
      ref={root}
      className="lightbox fixed inset-0 z-50 flex flex-col [background:color-mix(in_srgb,var(--color-neutral-900)_90%,transparent)] phone:z-70 phone:[background:var(--color-neutral-900)]"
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
          <span className="lightbox__count [color:color-mix(in_srgb,var(--color-bg)_65%,transparent)]">{`${index + 1} / ${items.length}`}</span>
        )}
        <div className="ml-auto flex gap-1 [&_button]:font-body [&_button]:text-sm [&_button]:py-[4px] [&_button]:px-[10px] [&_button]:rounded-sm [&_button]:[border:1px_solid_color-mix(in_srgb,var(--color-bg)_35%,transparent)] [&_button]:[background:transparent] [&_button]:text-bg [&_button]:cursor-pointer [&_button:hover]:[background:color-mix(in_srgb,var(--color-bg)_15%,transparent)] phone:[&_button]:min-w-[40px] phone:[&_button]:min-h-[40px]">
          <EditButton item={item} index={index} onEdit={onEdit} editable={editable} />
          {item.transparent && (
            <span role="group" aria-label="Design background" className="flex gap-1">
              {GROUNDS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  className={ground === value ? "seg-opt seg-opt--on" : "seg-opt"}
                  aria-pressed={ground === value}
                  onClick={() => chooseGround(value)}
                >
                  {label}
                </button>
              ))}
            </span>
          )}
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

      <div ref={stage} className={stageClass(actualSize, swipesEnabled)}>
        {swipesEnabled ? (
          <div
            ref={track}
            className="lightbox__track relative self-stretch flex-1 will-change-transform [--lightbox-gap:var(--space-4)]"
          >
            {slides.map(({ at, position }) => {
              const slide = items[position] as LightboxItem;
              return (
                <div
                  key={slide.id}
                  className={SLIDE[at]}
                  aria-hidden={at === "current" ? undefined : true}
                  inert={at !== "current"}
                >
                  <Picture
                    item={slide}
                    actualSize={actualSize}
                    active={at === "current"}
                    ground={ground}
                    onReady={markReady}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <Picture
            key={item.id}
            item={item}
            actualSize={actualSize}
            active
            ground={ground}
            onReady={markReady}
          />
        )}
      </div>
    </div>
  );
  return isPhone ? createPortal(box, document.body) : box;
}

/** Edit, for a caller that edits pictures (plan P8): never on a video. It leads the head's
 * buttons, the place the prototype gave its zoom hint. */
function EditButton({
  item,
  index,
  onEdit,
  editable = () => true,
}: {
  item: LightboxItem;
  index: number;
  onEdit: Props["onEdit"];
  editable: Props["editable"];
}) {
  if (onEdit === undefined || item.kind === "video" || !editable(item)) return null;
  return (
    <button type="button" className="inline-flex items-center gap-1" onClick={() => onEdit(index)}>
      <PencilSimpleIcon weight="bold" aria-hidden="true" />
      Edit
    </button>
  );
}

type SlidePlace = "previous" | "current" | "next";

/* The phone's carousel (phone/useCarousel.ts): the neighbours wait a track's width plus a gap
   either side, and the finger drags the whole strip, so a part-swipe shows both pictures. */
const SLIDE_BOX = "absolute inset-0 flex items-center justify-center";
const SLIDE: Record<SlidePlace, string> = {
  previous: `lightbox__slide--previous ${SLIDE_BOX} [transform:translateX(calc(-100%_-_var(--lightbox-gap)))]`,
  current: `lightbox__slide--current ${SLIDE_BOX}`,
  next: `lightbox__slide--next ${SLIDE_BOX} [transform:translateX(calc(100%_+_var(--lightbox-gap)))]`,
};

/* 1:1. Fit-to-screen has the browser downsampling a 4000px render, which is the one thing
   guaranteed to hide a resampling artefact, so the true-pixel view scrolls rather than shrinking. */
const ACTUAL =
  "lightbox__stage--actual items-start justify-start [&_:is(img,video)]:max-w-none [&_:is(img,video)]:max-h-none [&_:is(img,video)]:object-none";

/** The carousel's strip clips its neighbours even at 1:1, which otherwise scrolls. */
function stageClass(actualSize: boolean, swipesEnabled: boolean): string {
  let overflow = "";
  if (swipesEnabled) overflow = "overflow-hidden";
  else if (actualSize) overflow = "overflow-auto";
  return `lightbox__stage flex-1 min-h-0 flex pt-0 px-3 pb-3 ${actualSize ? ACTUAL : "items-center justify-center"} ${overflow} phone-landscape:p-[0_max(var(--space-3),env(safe-area-inset-right,0px))_max(var(--space-2),env(safe-area-inset-bottom,0px))_max(var(--space-3),env(safe-area-inset-left,0px))]`;
}

/** What a bare design is drawn on: white for dark ink, dark grey for light ink. The browser
 * remembers the last choice, so a run of designs keeps it. */
type Ground = "white" | "grey";
const GROUND_KEY = "lightbox-design-background";
const GROUNDS: { value: Ground; label: string }[] = [
  { value: "white", label: "White" },
  { value: "grey", label: "Grey" },
];
const GROUND_CLASS: Record<Ground, string> = {
  white: "[background:#ffffff]",
  grey: "[background:#444444]",
};

function storedGround(): Ground {
  return stored(GROUND_KEY) === "grey" ? "grey" : "white";
}

const DECODED_URLS = new Set<string>();
const MAX_DECODED_URLS = 200;
const MAX_PRELOAD_IN_FLIGHT = 2;

function rememberDecoded(url: string): boolean {
  if (DECODED_URLS.has(url)) return false;
  if (DECODED_URLS.size >= MAX_DECODED_URLS) {
    const oldest = DECODED_URLS.values().next().value;
    if (oldest !== undefined) DECODED_URLS.delete(oldest);
  }
  DECODED_URLS.add(url);
  return true;
}

function revealDecoded(image: HTMLImageElement, done: () => void) {
  if (typeof image.decode !== "function") {
    done();
    return;
  }
  image.decode().then(done, done);
}

function itemUrl(item: LightboxItem, actualSize: boolean): string {
  return actualSize ? (item.fullUrl ?? item.url) : item.url;
}

function Picture({
  item,
  actualSize,
  active,
  ground,
  onReady,
}: {
  item: LightboxItem;
  actualSize: boolean;
  active: boolean;
  ground: Ground;
  onReady: (url: string) => void;
}) {
  const targetUrl = itemUrl(item, actualSize);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const checked = useCheckedPicture(targetUrl, active && DECODED_URLS.has(targetUrl));
  const { src, failed } = useLayersShown(checked);
  const imgRef = useRef<HTMLImageElement>(null);
  const shown = DECODED_URLS.has(src) || failedUrl === src;
  const awaited = active && item.kind !== "video" && !shown;
  useWait("open picture", awaited ? targetUrl : null);

  useEffect(() => {
    const el = imgRef.current;
    if (el === null || !el.complete || el.naturalWidth === 0 || DECODED_URLS.has(src)) return;
    let cancelled = false;
    revealDecoded(el, () => {
      if (!cancelled) onReady(src);
    });
    return () => {
      cancelled = true;
    };
  }, [src, onReady]);

  if (item.kind === "video") {
    return (
      <video
        src={item.url}
        aria-label={item.label}
        className="lightbox__image max-w-full max-h-full object-contain"
        controls
        playsInline
        preload="metadata"
      />
    );
  }

  const placeholder = !shown && !actualSize ? item.placeholderUrl : undefined;
  return (
    <>
      {placeholder !== undefined && (
        <img
          src={placeholder}
          alt=""
          aria-hidden="true"
          decoding="async"
          className="lightbox__placeholder pointer-events-none absolute max-w-full max-h-full w-full h-full object-contain"
        />
      )}
      {!shown && placeholder === undefined && active && (
        <span
          aria-hidden="true"
          className="lightbox__spinner pointer-events-none absolute size-8 rounded-full border-2 border-bg/25 border-t-bg/85 animate-spin"
        />
      )}
      <img
        ref={imgRef}
        src={src}
        alt={item.label}
        decoding="async"
        fetchPriority={active ? "high" : "low"}
        onLoad={(event) => revealDecoded(event.currentTarget, () => onReady(src))}
        onError={() => setFailedUrl(src)}
        className={`lightbox__image max-w-full max-h-full object-contain transition-opacity duration-150 ${shown ? "opacity-100" : "opacity-0"} ${item.transparent ? GROUND_CLASS[ground] : ""}`.trimEnd()}
      />
      {failed && (
        <ErrorText className="absolute inset-x-0 bottom-4 mx-auto w-fit rounded-sm bg-bg px-3 py-2">
          {LAYERS_FAILED}
        </ErrorText>
      )}
    </>
  );
}

interface PreloadOptions {
  items: readonly LightboxItem[];
  index: number;
  actualSize: boolean;
  swipesEnabled: boolean;
  waitForCurrent: boolean;
  onDecoded: (url: string) => void;
}

/** Ordered neighbour URLs to warm ahead of a step. On phone, `index - 1..index + 1` are
 * already mounted in the carousel (which does not wrap), so lookahead reaches past them. */
function preloadTargets(
  items: readonly LightboxItem[],
  index: number,
  actualSize: boolean,
  swipesEnabled: boolean,
  direction: 1 | -1,
): string[] {
  const offsets = swipesEnabled
    ? [2 * direction, 3 * direction, 4 * direction, -2 * direction]
    : [1, -1, 2, -2];
  const urls: string[] = [];
  for (const delta of offsets) {
    const raw = index + delta;
    if (swipesEnabled && (raw < 0 || raw >= items.length)) continue;
    const target = items[((raw % items.length) + items.length) % items.length];
    if (target === undefined || target.kind === "video") continue;
    const url = itemUrl(target, actualSize);
    if (!urls.includes(url)) urls.push(url);
  }
  return urls;
}

/** The browser cache serves these to the `<img>`; the elements are kept so it holds them. */
function usePreloadNeighbours({
  items,
  index,
  actualSize,
  swipesEnabled,
  waitForCurrent,
  onDecoded,
}: PreloadOptions) {
  const loaded = useRef(new Map<string, HTMLImageElement>());
  const lastIndex = useRef(index);
  const direction = useRef<1 | -1>(1);

  useEffect(() => {
    if (index !== lastIndex.current) {
      direction.current = index < lastIndex.current ? -1 : 1;
      lastIndex.current = index;
    }
    if (items.length < 2 || waitForCurrent) return;
    const pending = preloadTargets(
      items,
      index,
      actualSize,
      swipesEnabled,
      direction.current,
    ).filter((url) => !loaded.current.has(url));
    if (pending.length === 0) return;

    let cancelled = false;
    const limit = swipesEnabled ? MAX_PRELOAD_IN_FLIGHT : pending.length;
    let cursor = 0;

    const launchNext = () => {
      if (cancelled || cursor >= pending.length) return;
      const url = pending[cursor] as string;
      cursor += 1;
      const image = new Image();
      image.decoding = "async";
      image.fetchPriority = "low";
      const finish = () => {
        if (!cancelled) launchNext();
      };
      image.onload = () => {
        revealDecoded(image, () => onDecoded(url));
        finish();
      };
      image.onerror = finish;
      image.src = url;
      loaded.current.set(url, image);
    };

    for (let i = 0; i < Math.min(limit, pending.length); i += 1) launchNext();
    return () => {
      cancelled = true;
    };
  }, [items, index, actualSize, swipesEnabled, waitForCurrent, onDecoded]);
}
