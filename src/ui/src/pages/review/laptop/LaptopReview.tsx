import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { BatchReview, ReviewListing } from "../../../api/batches";
import { words } from "../../../words";
import { editorUrl } from "../../batches/rowKinds";
import { arranged } from "../images";
import { Board, newBoard } from "../pictureBoard";
import { SetupLine } from "../parts/SetupLine";
import { Words } from "../parts/Words";
import { hasFlag } from "../reviewRules";
import { useAhead } from "../useAhead";
import { keepEnterFree, useKeys } from "../useKeys";
import { useLook } from "../useLook";
import type { Reviewing } from "../useReview";
import { GAP, isLong, LONG_STEP, NAME, useWall, type Wall } from "../useWall";
import { Decision } from "./Decision";
import { FirstImage } from "./FirstImage";
import { ImageWall } from "./ImageWall";
import { Strip } from "./Strip";

/** A big monitor is further away. */
const FAR =
  "min-[1700px]:[--text-lg:24px] min-[1700px]:[--text-md:16.5px] min-[1700px]:[--text-sm:15px] min-[1700px]:[--text-xs:14px]";

/** The batch's sizes as the custom properties the layout's classes read. */
function styleOf(sizes: Wall, listing: ReviewListing): CSSProperties {
  const step = isLong(listing) ? LONG_STEP : { title: 1, lead: 1 };
  const px = {
    "--head": sizes.head,
    "--foot": sizes.foot,
    "--edge": sizes.edge,
    "--picture": sizes.picture,
    "--between": sizes.between,
    "--wall": sizes.wall,
    "--colour": sizes.colour,
    "--gap": GAP,
    "--name": NAME,
    "--title": sizes.title * step.title,
    "--lead": sizes.lead * step.lead,
  };
  return Object.fromEntries([
    ...Object.entries(px).map(([name, size]) => [name, `${size}px`]),
    ["--photos-across", sizes.photosAcross],
    ["--colours-across", sizes.coloursAcross],
  ]);
}

/** What stands at the left for a listing without images: one whose file can't be read says why. */
function NoImages({ blocked }: Pick<ReviewListing, "blocked">) {
  return (
    <div className="mb-[12px] flex aspect-square w-(--picture) flex-col items-center justify-center gap-[8px] rounded-[10px] bg-surface p-[24px] text-center text-ink-muted">
      <b className="text-text">No images yet</b>
      {blocked.map(({ part, where, message }) => (
        <span key={`${part} ${where} ${message}`} className="text-md">
          {message}
        </span>
      ))}
    </div>
  );
}

function Header({
  review,
  at,
  listing,
  batchUrl,
  onGo,
}: {
  review: BatchReview;
  at: number;
  listing: ReviewListing;
  batchUrl: string;
  onGo: (row: string) => void;
}) {
  const approved = review.listings.filter((each) => each.reviewed).length;
  // Its background stops short of the ring round an image in the wall's first row.
  return (
    <header className="sticky top-0 z-2 flex h-(--head) flex-none items-center gap-[16px] px-(--edge) whitespace-nowrap [background:linear-gradient(var(--color-bg)_0_0)_top/100%_calc(100%-3px)_no-repeat]">
      <Link
        to={batchUrl}
        aria-label="Back to the batch"
        className="-mr-[6px] -ml-[10px] grid size-[36px] flex-none place-items-center rounded-[50%] text-[17px] text-ink-muted hover:bg-neutral-200"
      >
        <ArrowLeftIcon weight="bold" aria-hidden="true" />
      </Link>
      {/* As wide as the longest setup line, whatever this listing's says, so the strip stays put. */}
      <div className="min-w-0 flex-[1_0_546px] max-[1360px]:flex-[1_0_505px]">
        <h1 className="m-0 truncate text-lg leading-[1.15]">{review.label}</h1>
        <SetupLine setup={listing.setup} />
      </div>
      <Strip listings={review.listings} at={at} onGo={onGo} />
      {/* The room its second line and its arrow will take is kept. */}
      <p className="m-0 -mr-[10px] flex flex-none items-center py-[6px] pr-[30px] pl-[10px] text-md leading-[1.3] text-ink-muted max-[1360px]:pr-[27px] max-[1360px]:text-sm">
        <span className="min-h-[calc(2.6em+1px)] min-w-[12.1em] text-right">
          <b className="text-text">{approved}</b> of {review.listings.length} approved
        </span>
      </p>
    </header>
  );
}

/** One listing on a laptop: its first image, title and lead at the left, every other image on one
 * wall, and nothing that scrolls. The sizes are the whole batch's, so what is in one place on a
 * listing is there on the next. */
export function LaptopReview({
  reviewing,
  at,
  listing,
  batchUrl,
  onGo,
}: {
  reviewing: Reviewing;
  /** `listing`'s place in the batch. */
  at: number;
  listing: ReviewListing;
  batchUrl: string;
  onGo: (row: string) => void;
}) {
  const { review } = reviewing;
  const { listings } = review;
  const [board] = useState(newBoard);
  const page = useRef<HTMLDivElement>(null);
  const { ref, sizes } = useWall(listings);
  const images = arranged(listing);
  const { look, now, lookAt, step } = useLook(listing.row, images);

  /** Round the ends. */
  const go = (by: 1 | -1) => {
    const next = listings.at((at + by) % listings.length);
    if (next) onGo(next.row);
  };
  useAhead(listing, listings, at);

  const flag = (id: string) => reviewing.flag(listing, id, !hasFlag(listing, id));
  // One every listing has is changed in the template, for all of them.
  const flagNow = now && now.kind !== "shared" ? () => flag(now.id) : null;
  useKeys({
    j: () => go(1),
    k: () => go(-1),
    ArrowLeft: () => step(-1),
    ArrowRight: () => step(1),
    ...(flagNow && { f: flagNow }),
    ...(look && { Escape: () => lookAt(null) }),
  });

  // Tab begins at the header on each listing, with nothing ringed.
  useEffect(() => page.current?.focus({ preventScroll: true }), [listing.row]);

  return (
    <Board value={board}>
      <div
        ref={ref}
        onMouseDown={keepEnterFree}
        style={styleOf(sizes, listing)}
        className={`flex min-h-0 flex-[1_0_640px] flex-col bg-bg text-text ${FAR}`}
      >
        <div ref={page} tabIndex={-1} className="flex min-h-0 flex-1 flex-col [outline:none]">
          <p role="status" className="sr-only">
            {words(listing.name)}, {at + 1} of {listings.length}
          </p>
          <Header review={review} at={at} listing={listing} batchUrl={batchUrl} onGo={onGo} />
          <div className="grid min-h-0 flex-1 grid-cols-[var(--picture)_var(--wall)] grid-rows-[minmax(0,1fr)_var(--foot)] gap-x-(--between) px-(--edge)">
            <section
              aria-label="First image, title and lead"
              className="row-span-2 -mt-[4px] -mr-[4px] -ml-[14px] overflow-x-hidden overflow-y-auto pt-[4px] pr-[4px] pl-[14px] [scrollbar-width:none]"
            >
              {now ? (
                <FirstImage
                  listing={listing}
                  image={now}
                  first={images.first}
                  onFirst={() => lookAt(null)}
                  onStep={images.shown.length > 1 ? step : null}
                  onFlag={flagNow}
                />
              ) : (
                <NoImages blocked={listing.blocked} />
              )}
              <Words listing={listing} />
            </section>
            <ImageWall
              key={listing.row}
              listing={listing}
              images={images}
              now={now}
              onLook={lookAt}
              onFlag={flag}
            />
            <footer className="sticky bottom-0 flex items-center gap-[16px] bg-bg text-md whitespace-nowrap max-[1360px]:gap-[12px]">
              <Link
                to={editorUrl(review.id, listing)}
                title="Open this listing in the full editor"
                className="btn-quiet m-0 text-md leading-[1.3]"
              >
                Full editor <ArrowSquareOutIcon className="text-[14px]" aria-hidden="true" />
              </Link>
              <Decision
                at={at}
                listing={listing}
                reviewing={reviewing}
                covered={false}
                onGo={onGo}
              />
            </footer>
          </div>
        </div>
      </div>
    </Board>
  );
}
