import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { type ReactNode, useId, useRef } from "react";
import { Chip } from "../../components/ui/Chip";
import { EmptyState } from "../../components/ui/EmptyState";
import { IconButton } from "../../components/ui/IconButton";
import { Switch } from "../../components/ui/Switch";
import { KICKER, PANEL } from "../../phone/GlassDetail";
import { usePager } from "../../phone/usePager";

/** The phone's Variants colours (spec R7, interactions *Variants*): a slide per colour with the
 * design on it and the colour's switch, then the colours on sale, each going to its slide.
 * One slide is on screen at a time, so the pager's motion fits (the hero's, plan P4) and only
 * the shown slide's picture loads; the caller preloads its neighbours. */
export function ColourSlideshow({
  colours,
  enabled,
  shown,
  swatches,
  onShow,
  onToggle,
  picture,
  tag,
}: {
  /** Every colour, in slide order. */
  colours: readonly string[];
  enabled: readonly string[];
  shown: string;
  swatches: Readonly<Record<string, string>>;
  onShow: (colour: string) => void;
  onToggle: (colour: string, on: boolean) => void;
  picture: ReactNode;
  /** The shown colour's tone or own-design tags. */
  tag: ReactNode;
}) {
  const zone = useRef<HTMLDivElement>(null);
  const { previous, next } = usePager(zone, { items: colours, current: shown, onPick: onShow });
  const onSale = colours.filter((colour) => enabled.includes(colour));
  const on = enabled.includes(shown);
  const position = colours.indexOf(shown) + 1;
  const onSaleId = useId();

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-clip">
        <div
          ref={zone}
          role="group"
          aria-roledescription="slide"
          aria-label={`${shown}, ${position} of ${colours.length}`}
          className={PANEL}
        >
          <div className="preview-stage h-[300px] min-h-0 p-[4px] [&_img]:max-h-full! [&_img]:max-w-full [&_img]:object-contain phone-landscape:h-[220px]">
            {picture}
          </div>
          <div className="flex items-center gap-2">
            <Swatch colour={swatches[shown]} off={!on} />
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
      <div className="flex items-center justify-between">
        <IconButton
          label="Previous colour"
          disabled={previous === null}
          onClick={() => previous !== null && onShow(previous)}
        >
          <CaretLeftIcon aria-hidden="true" />
        </IconButton>
        <span className="text-sm text-ink-soft tabular-nums">{`${position} / ${colours.length} · swipe`}</span>
        <IconButton
          label="Next colour"
          disabled={next === null}
          onClick={() => next !== null && onShow(next)}
        >
          <CaretRightIcon aria-hidden="true" />
        </IconButton>
      </div>
      <div role="group" aria-labelledby={onSaleId} className={PANEL}>
        <span id={onSaleId} className={KICKER}>
          {`On sale · ${onSale.length} of ${colours.length}`}
        </span>
        {onSale.length === 0 ? (
          <EmptyState>No colours on sale yet.</EmptyState>
        ) : (
          <div className="chips">
            {onSale.map((colour) => (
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
    </div>
  );
}

/** The colour's sampled shade, as the desktop's colour rows draw it. */
function Swatch({ colour, off = false }: { colour: string | undefined; off?: boolean }) {
  if (colour === undefined) return null;
  return (
    <span
      className={`color-row__swatch${off ? " opacity-45" : ""}`}
      style={{ background: colour }}
      aria-hidden="true"
    />
  );
}
