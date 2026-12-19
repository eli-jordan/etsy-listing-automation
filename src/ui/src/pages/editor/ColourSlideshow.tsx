import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Chip } from "../../components/ui/Chip";
import { EmptyState } from "../../components/ui/EmptyState";
import { Segmented, type SegmentedOption } from "../../components/ui/Segmented";
import { Switch } from "../../components/ui/Switch";
import { PANEL } from "../../phone/GlassDetail";
import { prefersReducedMotion } from "../../phone/motion";
import { usePager } from "../../phone/usePager";
import type { Tone } from "./artwork";

type Filter = "all" | Tone | "on";

/** The phone's Variants colours (spec R7, interactions *Variants*): a filter over a slide per
 * colour, with the design on it and a frosted bar holding the colour's switch, then a rail of
 * every colour, then the colours on sale, each going to its slide. One slide is on screen at a
 * time, so the pager's motion fits (the hero's, plan P4) and only the shown slide's picture
 * loads; the caller preloads its neighbours. `children` sit under the rail: they speak of the
 * shown colour. */
export function ColourSlideshow({
  colours,
  enabled,
  tones,
  shown,
  swatches,
  onShow,
  onToggle,
  picture,
  tag,
  children,
}: {
  /** Every colour, in slide order. */
  colours: readonly string[];
  enabled: readonly string[];
  tones: Readonly<Record<string, Tone>>;
  shown: string;
  swatches: Readonly<Record<string, string>>;
  onShow: (colour: string) => void;
  onToggle: (colour: string, on: boolean) => void;
  picture: ReactNode;
  /** The shown colour's tone or own-design tags. */
  tag: ReactNode;
  children?: ReactNode;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const listed = colours.filter((colour) => matches(filter, colour, enabled, tones));
  const onSale = colours.filter((colour) => enabled.includes(colour));

  // A colour the filter hides (a new filter, or a switch turned off under On) gives way to the
  // nearest colour it shows.
  const hidden = listed.length > 0 && !listed.includes(shown);
  const nearest = hidden ? nearestListed(listed, colours, shown) : shown;
  useEffect(() => {
    if (nearest !== shown) onShow(nearest);
  }, [nearest, shown, onShow]);

  function showFromChip(colour: string) {
    if (!listed.includes(colour)) setFilter("all");
    onShow(colour);
  }

  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Show colours"
        value={filter}
        options={filterOptions(colours, onSale.length, tones)}
        onChange={setFilter}
        className="w-full [&>.seg-opt]:flex-1"
      />
      {listed.length === 0 ? (
        <EmptyState>No colours here.</EmptyState>
      ) : (
        <Slides
          listed={listed}
          on={enabled.includes(shown)}
          shown={shown}
          swatches={swatches}
          onShow={onShow}
          onToggle={onToggle}
          picture={picture}
          tag={tag}
          enabled={enabled}
        />
      )}
      {children}
      <OnSale
        colours={onSale}
        of={colours.length}
        shown={shown}
        swatches={swatches}
        onShow={showFromChip}
      />
    </div>
  );
}

function matches(
  filter: Filter,
  colour: string,
  enabled: readonly string[],
  tones: Readonly<Record<string, Tone>>,
): boolean {
  if (filter === "all") return true;
  if (filter === "on") return enabled.includes(colour);
  return tones[colour] === filter;
}

/** The first listed colour after `shown` in slide order, else the last listed one. */
function nearestListed(listed: readonly string[], colours: readonly string[], shown: string) {
  const at = colours.indexOf(shown);
  return listed.find((colour) => colours.indexOf(colour) > at) ?? listed.at(-1) ?? shown;
}

/** All and On carry their counts, as the prototype's tabs do; Dark and Light only when the
 * garment gives its colours a shade. */
function filterOptions(
  colours: readonly string[],
  onSale: number,
  tones: Readonly<Record<string, Tone>>,
): SegmentedOption<Filter>[] {
  const shaded = colours.some((colour) => tones[colour] !== undefined);
  return [
    { value: "all", label: `All ${colours.length}` },
    ...(shaded
      ? ([
          { value: "dark", label: "Dark" },
          { value: "light", label: "Light" },
        ] as const)
      : []),
    { value: "on", label: `On ${onSale}` },
  ];
}

/** The shown slide, filling its width, with the colour's bar over its foot, and the rail. */
function Slides({
  listed,
  enabled,
  on,
  shown,
  swatches,
  onShow,
  onToggle,
  picture,
  tag,
}: {
  listed: readonly string[];
  enabled: readonly string[];
  on: boolean;
  shown: string;
  swatches: Readonly<Record<string, string>>;
  onShow: (colour: string) => void;
  onToggle: (colour: string, on: boolean) => void;
  picture: ReactNode;
  tag: ReactNode;
}) {
  const zone = useRef<HTMLDivElement>(null);
  usePager(zone, { items: listed, current: shown, onPick: onShow });
  const position = listed.indexOf(shown) + 1;

  return (
    <>
      <div className="overflow-x-clip">
        <div
          ref={zone}
          role="group"
          aria-roledescription="slide"
          aria-label={`${shown}, ${position} of ${listed.length}`}
          className="preview-stage rounded-[22px] [&_img]:h-auto [&_img]:max-h-none! [&_img]:w-full phone-landscape:h-[220px] phone-landscape:[&_img]:h-full phone-landscape:[&_img]:w-auto phone-landscape:[&_img]:object-contain"
        >
          {picture}
          <div className="glass absolute right-2 bottom-2 left-2 flex items-center gap-2 rounded-[18px] py-[6px] pr-2 pl-3">
            <Swatch colour={swatches[shown]} off={!on} size="size-[22px]" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-md font-semibold">{shown}</span>
              <span className="flex flex-wrap items-center gap-[6px] text-sm text-ink-soft">
                {on ? "On sale" : "Not on sale"}
                {tag}
              </span>
            </span>
            <Switch checked={on} onChange={(next) => onToggle(shown, next)} label={shown} />
          </div>
        </div>
      </div>
      <span className="-my-1 text-center text-sm text-ink-soft tabular-nums">{`${position} / ${listed.length} · swipe`}</span>
      <Rail colours={listed} enabled={enabled} shown={shown} swatches={swatches} onShow={onShow} />
    </>
  );
}

/** Every listed colour as a swatch, the shown one ringed and the ones on sale ticked; a tap
 * goes to its slide. The rail scrolls the shown swatch into its middle. */
function Rail({
  colours,
  enabled,
  shown,
  swatches,
  onShow,
}: {
  colours: readonly string[];
  enabled: readonly string[];
  shown: string;
  swatches: Readonly<Record<string, string>>;
  onShow: (colour: string) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = rail.current;
    const swatch = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !swatch || typeof strip.scrollTo !== "function") return;
    strip.scrollTo({
      left: swatch.offsetLeft - (strip.clientWidth - swatch.offsetWidth) / 2,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, [shown, colours]);

  return (
    <div
      ref={rail}
      role="group"
      aria-label="Every colour"
      className="relative flex gap-[2px] overflow-x-auto [scrollbar-width:none]"
    >
      {colours.map((colour) => {
        const on = enabled.includes(colour);
        return (
          <button
            key={colour}
            type="button"
            aria-label={`${colour}, ${on ? "on sale" : "not on sale"}`}
            aria-pressed={colour === shown}
            onClick={() => onShow(colour)}
            className="relative grid size-11 flex-none place-items-center rounded-[50%] aria-pressed:[box-shadow:inset_0_0_0_2px_var(--color-accent)]"
          >
            <Swatch
              colour={swatches[colour] ?? "var(--color-divider)"}
              off={!on}
              size="size-[30px]"
            />
            {on && (
              <span className="absolute right-[3px] bottom-[3px] grid size-[15px] place-items-center rounded-[50%] text-[9px] text-white [background:var(--color-accent)] [box-shadow:0_0_0_2px_var(--color-bg)]">
                <CheckIcon weight="bold" aria-hidden="true" />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** The colours on sale at a glance, each a chip that goes to its slide. */
function OnSale({
  colours,
  of,
  shown,
  swatches,
  onShow,
}: {
  colours: readonly string[];
  of: number;
  shown: string;
  swatches: Readonly<Record<string, string>>;
  onShow: (colour: string) => void;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className={PANEL}>
      <div className="flex items-baseline justify-between gap-2">
        <span id={id} className="text-md font-semibold">
          {`On sale · ${colours.length} of ${of}`}
        </span>
        {colours.length > 0 && <span className="text-sm text-ink-faint">tap one to see it</span>}
      </div>
      {colours.length === 0 ? (
        <EmptyState>No colours on sale yet.</EmptyState>
      ) : (
        <div className="chips">
          {colours.map((colour) => (
            <Chip
              key={colour}
              on={colour === shown}
              ariaLabel={`Show ${colour}`}
              onClick={() => onShow(colour)}
              className="flex-row items-center gap-[6px]"
            >
              <Swatch colour={swatches[colour]} />
              {colour}
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}

/** The colour's sampled shade, as the desktop's colour rows draw it; `size` grows it. */
function Swatch({
  colour,
  off = false,
  size = "",
}: {
  colour: string | undefined;
  off?: boolean;
  size?: "" | "size-[22px]" | "size-[30px]";
}) {
  if (colour === undefined) return null;
  return (
    <span
      className={`color-row__swatch ${size}${off ? " opacity-45" : ""}`.trimEnd()}
      style={{ background: colour }}
      aria-hidden="true"
    />
  );
}
