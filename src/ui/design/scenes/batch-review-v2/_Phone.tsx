// The same review on a phone: the pictures lead, the button stays under the thumb.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { useEffect, useRef } from "react";
import type { Media } from "./_fixtures";
import {
  groups,
  Playing,
  SetupCheck,
  short,
  type Start,
  Tags,
  Tile,
  useReview,
  Words,
} from "./_parts";
import { MainButton, PictureTools, Undo } from "./_Review";

export function PhoneReview({ start }: { start: Start }) {
  const review = useReview(start);
  const { listing, listings, at, go, look, setLook, flagged, flag, patch } = review;
  const { cover, photos, colours, cards } = groups(listing);
  const shown = look === null ? cover : listing.media[look];
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    page.current?.scrollTo({ top: 0 });
  }, [at]);
  const grid = (media: Media[], across: number) => (
    <div className="m__grid" style={{ gridTemplateColumns: `repeat(${across}, 1fr)` }}>
      {media.map((m) => (
        <Tile
          key={m.id}
          media={m}
          flagged={flagged(listing).includes(m)}
          now={shown === m}
          onLook={() => {
            setLook(listing.media.indexOf(m));
            page.current?.scrollTo({ top: 0, behavior: "smooth" });
          }}
          onFlag={() => flag(listing, m)}
        />
      ))}
    </div>
  );
  return (
    <div className="br m">
      <div className="m__scroll" ref={page}>
        <div className="m__top">
          <button type="button" className="m__round" aria-label="Back to the batch" data-goto="batch-create-lofi/batch-summary">
            <ArrowLeftIcon weight="bold" />
          </button>
          <span className="m__pill">
            <button type="button" aria-label="Previous listing" onClick={() => go(at - 1)}>
              <CaretLeftIcon weight="bold" />
            </button>
            {at + 1} of {listings.length}
            <button type="button" aria-label="Next listing" onClick={() => go(at + 1)}>
              <CaretRightIcon weight="bold" />
            </button>
          </span>
        </div>
        <div className="m__big">
          <span className="br-pic">
            <Playing media={shown} />
          </span>
        </div>
        <div className="m__sheet">
          <div className="m__bar">
            <span>{shown === cover ? <b>First image, {cover.colour}</b> : <b>{short(shown)}</b>}</span>
            <PictureTools review={review} media={shown} />
          </div>
          {grid([cover, ...photos], 3)}
          <div>
            <h2>Each colour</h2>
            {grid(colours, colours.length % 4 === 0 ? 4 : 3)}
          </div>
          <Words
            key={`t-${listing.id}`}
            label="Title"
            className="is-title"
            value={listing.title}
            max={140}
            onChange={(title) => patch(listing.id, { title })}
          />
          <Words
            key={`l-${listing.id}`}
            label="Description lead"
            value={listing.lead}
            onChange={(lead) => patch(listing.id, { lead })}
          />
          <SetupCheck review={review} />
          <Tags key={listing.id} tags={listing.tags} />
          <div>
            <h2>On every listing</h2>
            {grid(cards, 4)}
          </div>
        </div>
      </div>
      <div className="m__act">
        <Undo review={review} />
        <MainButton review={review} hint={false} />
      </div>
    </div>
  );
}
