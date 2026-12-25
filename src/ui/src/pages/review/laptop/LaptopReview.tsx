import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { ReviewListing } from "../../../api/batches";
import { words } from "../../../words";
import { useEditorLinks } from "../editorUrls";
import { type Arranged, arranged } from "../images";
import { Board, newBoard } from "../pictureBoard";
import { LargeView } from "../parts/LargeView";
import { Words } from "../parts/Words";
import { canFlag, hasFlag } from "../reviewRules";
import { useAhead } from "../useAhead";
import { keepEnterFree, type Keys, useKeys } from "../useKeys";
import { useLook } from "../useLook";
import type { Reviewing } from "../useReview";
import { GAP, isLong, LONG_STEP, NAME, useWall, type Wall } from "../useWall";
import { type Wording, writeIn } from "../useWords";
import { useZoom } from "../useZoom";
import { Decision } from "./Decision";
import { FirstImage } from "./FirstImage";
import { Header } from "./Header";
import { ImageWall } from "./ImageWall";
import { TagsButton } from "./TagsButton";

/** A big monitor is further away. */
const FAR =
  "min-[1700px]:[--text-lg:24px] min-[1700px]:[--text-md:16.5px] min-[1700px]:[--text-sm:15px] min-[1700px]:[--text-xs:14px]";

/** The batch's sizes as the custom properties the layout's classes read. */
function styleOf(sizes: Wall, listing: Pick<ReviewListing, "title" | "lead">): CSSProperties {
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

/** The image being looked at, over the title and the lead. */
function Left({
  listing,
  images: { first, shown },
  look: { now, lookAt, step },
  wording,
  zoomed,
  side,
  covered,
  onLarge,
  onFlag,
}: {
  listing: ReviewListing;
  images: Arranged;
  look: ReturnType<typeof useLook>;
  wording: Wording;
  zoomed: boolean;
  side: number;
  /** The image is open large. */
  covered: boolean;
  onLarge: () => void;
  onFlag: (id: string) => void;
}) {
  return (
    <section
      aria-label="First image, title and lead"
      className="row-span-2 -mt-[4px] -mr-[4px] -ml-[14px] overflow-x-hidden overflow-y-auto pt-[4px] pr-[4px] pl-[14px] [scrollbar-width:none]"
    >
      {now ? (
        <FirstImage
          listing={listing}
          image={now}
          first={first}
          zoomed={zoomed}
          side={side}
          covered={covered}
          onLarge={onLarge}
          onFirst={() => lookAt(null)}
          onStep={shown.length > 1 ? step : null}
          onFlag={onFlag}
        />
      ) : (
        <NoImages blocked={listing.blocked} />
      )}
      <Words listing={listing} wording={wording} />
    </section>
  );
}

/** Over the page and under what is open on it: a press beside that closes it. */
function Scrim({ on, onClose }: { on: boolean; onClose: () => void }) {
  return (
    on && (
      <div
        data-scrim
        aria-hidden="true"
        onClick={onClose}
        className="absolute inset-0 z-1 bg-[rgb(32_30_29/30%)]"
      />
    )
  );
}

/** One listing on a laptop: its first image, title and lead at the left, every other image on one
 * wall, and nothing that scrolls. The sizes are the whole batch's, so what is in one place on a
 * listing is there on the next. */
export function LaptopReview({
  reviewing,
  wording,
  at,
  listing,
  batchUrl,
  onGo,
}: {
  reviewing: Reviewing;
  wording: Wording;
  /** `listing`'s place in the batch. */
  at: number;
  listing: ReviewListing;
  batchUrl: string;
  /** Once the listing's words are saved; `act` is done just before. */
  onGo: (row: string, act?: () => void) => void;
}) {
  const { review } = reviewing;
  const { listings } = review;
  const [board] = useState(newBoard);
  const [cover, setCover] = useState<{ row: string; is: "batch" | "large" | "tags" } | null>(null);
  /** How often a press needed the question about the setup answered first. */
  const [pointed, setPointed] = useState(0);
  const point = () => setPointed((times) => times + 1);
  const page = useRef<HTMLDivElement>(null);
  const { ref, sizes, listings: sized } = useWall(listings, wording.isTouched);
  const images = arranged(listing);
  const look = useLook(listing.row, images);
  const write = useSearchParams()[0].get("write");
  const { now, lookAt, step } = look;
  const editor = useEditorLinks(listing, now?.id ?? null);

  /** Round the ends, and from where the seller is going already. */
  const go = (by: 1 | -1) => {
    const going = listings.findIndex(({ row }) => row === wording.leavingTo);
    const next = listings.at(((going < 0 ? at : going) + by) % listings.length);
    if (next) onGo(next.row);
  };
  const sharpen = useAhead(listing, listings, at);
  const { zoomed, toggle } = useZoom(listing.row);
  const onZoom = images.shown.some(({ print }) => print) ? toggle : null;

  const flag = (id: string) => reviewing.flag(listing, id, !hasFlag(listing, id));
  // Going to another listing uncovers it, by the browser's Back too.
  const open = cover?.row === listing.row ? cover.is : null;
  const uncover = useCallback(() => setCover(null), []);
  const showBatch = (on: boolean) => setCover(on ? { row: listing.row, is: "batch" } : null);
  const showLarge = () => setCover({ row: listing.row, is: "large" });
  const choose = useCallback(
    (row: string) => {
      uncover();
      onGo(row);
    },
    [onGo, uncover],
  );
  const covering: Record<"batch" | "large" | "tags", Keys> = {
    batch: { "?": uncover },
    large: {},
    tags: {},
  };
  useKeys(
    open
      ? covering[open]
      : {
          "?": () => showBatch(true),
          j: () => go(1),
          k: () => go(-1),
          ArrowLeft: () => step(-1),
          ArrowRight: () => step(1),
          ...(now && { " ": showLarge }),
          ...(now && canFlag(now) && { f: () => flag(now.id) }),
          ...(onZoom && { z: onZoom }),
          ...(look.look && { Escape: () => lookAt(null) }),
        },
  );

  // Tab begins at the header on each listing, with nothing ringed.
  useEffect(() => page.current?.focus({ preventScroll: true }), [listing.row]);
  useEffect(() => {
    if (write === "title" || write === "lead") writeIn(write);
  }, [write, listing.row]);

  return (
    <Board value={board}>
      <div
        ref={ref}
        onMouseDown={keepEnterFree}
        style={styleOf(sizes, sized.find(({ row }) => row === listing.row) ?? listing)}
        className={`relative flex min-h-0 flex-[1_0_640px] flex-col bg-bg text-text ${FAR}`}
      >
        <div ref={page} tabIndex={-1} className="flex min-h-0 flex-1 flex-col [outline:none]">
          <p role="status" className="sr-only">
            {words(listing.name)}, {at + 1} of {listings.length}
          </p>
          <Header
            reviewing={reviewing}
            at={at}
            listing={listing}
            batchUrl={batchUrl}
            onPoint={point}
            onGo={choose}
            open={open === "batch"}
            onOpen={showBatch}
          />
          <Scrim on={open === "batch"} onClose={uncover} />
          <div
            data-covered={open !== null || wording.cursor !== null || undefined}
            className="grid min-h-0 flex-1 grid-cols-[var(--picture)_var(--wall)] grid-rows-[minmax(0,1fr)_var(--foot)] gap-x-(--between) px-(--edge)"
          >
            <Left
              listing={listing}
              images={images}
              look={look}
              wording={wording}
              zoomed={zoomed}
              side={sizes.picture}
              covered={open === "large"}
              onLarge={showLarge}
              onFlag={flag}
            />
            <ImageWall
              key={listing.row}
              listing={listing}
              images={images}
              now={now}
              sizes={sizes}
              zoomed={zoomed}
              sharpen={sharpen}
              onZoom={onZoom}
              onLook={lookAt}
              onLarge={(id) => {
                lookAt(id);
                showLarge();
              }}
              onFlag={flag}
            />
            <footer className="sticky bottom-0 flex items-center gap-[16px] bg-bg text-md whitespace-nowrap max-[1360px]:gap-[12px]">
              <TagsButton
                tags={listing.tags}
                open={open === "tags"}
                onOpen={(on) => setCover(on ? { row: listing.row, is: "tags" } : null)}
                onChange={(tags) => reviewing.tag(listing, tags)}
              />
              <Link
                to={editor.full}
                onClick={editor.remember}
                title="Open this listing in the full editor"
                className="btn-quiet m-0 text-md leading-[1.3]"
              >
                Full editor <ArrowSquareOutIcon className="text-[14px]" aria-hidden="true" />
              </Link>
              <Decision
                at={at}
                listing={listing}
                reviewing={reviewing}
                editor={editor}
                wording={wording}
                covered={open !== null}
                pointed={pointed}
                onPoint={point}
                onGo={onGo}
              />
            </footer>
          </div>
        </div>
        {open === "large" && now && (
          <LargeView
            listing={listing}
            image={now}
            count={listings.length}
            zoomed={zoomed}
            onZoom={toggle}
            onLook={lookAt}
            onFlag={flag}
            onClose={uncover}
          />
        )}
      </div>
    </Board>
  );
}
