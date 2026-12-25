import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { ReviewListing } from "../../../api/batches";
import { onPageEntry } from "../../../phone/sheetHistory";
import { useAboveKeyboard } from "../../../phone/useAboveKeyboard";
import { words } from "../../../words";
import { OVER_REVIEW } from "../../editor/wayBack";
import { useEditorLinks } from "../editorUrls";
import { arranged } from "../images";
import { Board, newBoard } from "../pictureBoard";
import { NoImages } from "../parts/NoImages";
import { PartLine } from "../parts/PartLine";
import { Words } from "../parts/Words";
import { countOf, hasFlag } from "../reviewRules";
import type { SeenImages } from "../seenImages";
import { useAhead } from "../useAhead";
import { useNextWait } from "../useNextWait";
import { useOpening } from "../useOpening";
import type { Reviewing } from "../useReview";
import type { Wording } from "../useWords";
import { useZoom } from "../useZoom";
import { BatchSheet } from "./BatchSheet";
import { Foot } from "./Foot";
import { COLUMN, NO_KEYS } from "./look";
import { OneImage } from "./OneImage";
import { PhoneFirst } from "./PhoneFirst";
import { PhoneCount, PhoneHeader } from "./PhoneHeader";
import { PhoneWall } from "./PhoneWall";
import { SetupSheet } from "./SetupSheet";
import { TagsSheet } from "./TagsSheet";
import { useCovers } from "./useCovers";
import { useWalk, WORDS } from "./useWalk";

const REST =
  "flex min-h-[44px] cursor-pointer items-center justify-center gap-[7px] rounded-[10px] border-0 px-[8px] whitespace-nowrap text-ink-muted no-underline [background:var(--color-neutral-200)] [font:600_var(--text-sm)/1.4_var(--font-body)]";

/** One listing on a phone, read from top to bottom: its first image, title and lead, and then every
 * other image. The button under the thumb brings up what hasn't been seen, and then approves. */
export function PhoneReview({
  reviewing,
  wording,
  seen,
  at,
  listing,
  batchUrl,
  onGo: leave,
}: {
  reviewing: Reviewing;
  wording: Wording;
  /** The images seen so far, on every listing. */
  seen: SeenImages;
  /** `listing`'s place in the batch. */
  at: number;
  listing: ReviewListing;
  batchUrl: string;
  /** Once the listing's words are saved; `act` is done just before. */
  onGo: (row: string, act?: () => void) => void;
}) {
  const { listings } = reviewing.review;
  const { canAsk, settle, forgetLast } = reviewing;
  const [board] = useState(newBoard);
  const onGo = useNextWait(listing.row, board, leave);
  const whole = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  useAboveKeyboard(whole);
  const images = arranged(listing);
  const { first, photos, colours, shared, shown } = images;
  const editor = useEditorLinks(listing, first?.id ?? null);
  const sharpen = useAhead(listing, reviewing, at, true);
  const { zoomed, toggle } = useZoom(listing.row);
  const flag = (id: string) => reviewing.flag(listing, id, !hasFlag(listing, id));

  const covers = useCovers(listing, images, page);
  const { image, covered, close } = covers;
  const { step, down } = useWalk({
    listing: wording.listing ?? listing,
    images,
    board,
    seen,
    page,
    covered,
    large: image?.id ?? null,
    onMoved: forgetLast,
  });
  const goDown = () => {
    forgetLast();
    down();
  };

  const navigate = useNavigate();
  const opened = useEditorLinks(listing, image?.id ?? null);
  const edit = (to: string) => {
    close();
    onPageEntry(() => {
      opened.remember();
      void navigate(to, { state: OVER_REVIEW });
    });
  };

  useOpening(whole, listing.row);

  return (
    <Board value={board}>
      <div
        ref={whole}
        tabIndex={-1}
        className={`${COLUMN} ${NO_KEYS} flex min-h-0 flex-1 flex-col bg-bg text-text [outline:none]`}
      >
        <p role="status" className="sr-only">
          {words(listing.name)}, {at + 1} of {listings.length}
        </p>
        <PhoneHeader batchUrl={batchUrl} title={words(listing.name)}>
          <PhoneCount listings={listings} open={covers.batch} onOpen={() => covers.open("batch")} />
        </PhoneHeader>
        <div
          ref={page}
          data-page
          className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain [container-type:size] [scrollbar-width:none]"
        >
          {/* The first screen is the listing by itself: the images begin under its edge. */}
          <div className="grid min-h-[100cqh] grid-rows-[auto_minmax(0,1fr)_auto] pb-[12px]">
            {first ? (
              <PhoneFirst
                listing={listing}
                image={first}
                zoomed={zoomed}
                covered={image === first}
                onLarge={() => covers.enlarge(first.id)}
                onFlag={flag}
              />
            ) : (
              <NoImages blocked={listing.blocked} className="h-[min(100cqw,60cqh)]" />
            )}
            <div
              {...{ [WORDS]: true }}
              className="px-[16px] pt-[4px] pb-[12px] [--lead-room:22px] [--lead:16px] [--title-room:30px] [--title:20px] [&_textarea]:scroll-my-[28px]"
            >
              <Words listing={listing} wording={wording} />
              <div className="relative">
                <ul
                  aria-label="Made with"
                  className="m-0 grid list-none justify-items-start gap-[3px] p-0 pr-[24px] text-md leading-[1.4] whitespace-nowrap"
                >
                  {listing.setup.map((line) => (
                    <li key={line.part} className="max-w-full">
                      <PartLine line={line} />
                    </li>
                  ))}
                </ul>
                {listing.setup.length > 0 && (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label="See the files, sizes and prices"
                    onClick={() => covers.open("setup")}
                    className="absolute -inset-x-[8px] -inset-y-[6px] flex cursor-pointer items-center justify-end rounded-[10px] border-0 bg-transparent px-[12px] text-ink-muted"
                  >
                    <CaretRightIcon weight="bold" className="text-[13px]" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
            {/* What is seldom looked at comes before the images, so the last image is the end. */}
            <div className="grid auto-cols-fr grid-flow-col gap-[8px] px-[16px]">
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={covers.tags}
                onClick={() => covers.open("tags")}
                className={REST}
              >
                {countOf(listing.tags)}
                <CaretDownIcon weight="bold" className="text-[11px]" aria-hidden="true" />
              </button>
              {shared[0] && (
                <button
                  type="button"
                  title="The same on every listing"
                  onClick={() => shared[0] && covers.enlarge(shared[0].id)}
                  className={REST}
                >
                  Size and info
                </button>
              )}
              <Link to={editor.full} state={OVER_REVIEW} onClick={editor.remember} className={REST}>
                Full editor <ArrowSquareOutIcon className="text-[14px]" aria-hidden="true" />
              </Link>
            </div>
          </div>
          {[...photos, ...colours].some((image) => image !== first) && (
            <PhoneWall
              key={listing.row}
              listing={listing}
              images={images}
              zoomed={zoomed}
              sharpen={sharpen}
              onZoom={shown.some(({ print }) => print) ? toggle : null}
              onLarge={covers.enlarge}
            />
          )}
        </div>
        <Foot
          at={at}
          listing={listing}
          reviewing={reviewing}
          editor={editor}
          wording={wording}
          covered={covered}
          step={step}
          onDown={goDown}
          onGo={onGo}
        />
      </div>
      {covers.batch && (
        <BatchSheet
          title={reviewing.review.label}
          listings={listings}
          at={at}
          onGo={(row) => {
            close();
            onGo(row);
          }}
          onClose={close}
        />
      )}
      {covers.setup && (
        <SetupSheet
          setup={listing.setup}
          batchs={reviewing.review.setup}
          canAsk={(line) => !listing.reviewed && canAsk(listing, line)}
          onAsk={(line) => {
            close();
            settle(listing, line, "ask");
          }}
          onEdit={(part) => edit(editor.setup[part])}
          onClose={close}
        />
      )}
      <TagsSheet
        key={listing.row}
        tags={listing.tags}
        open={covers.tags}
        onChange={(tags) => reviewing.tag(listing, tags)}
        onClose={close}
      />
      {image && (
        <OneImage
          listing={listing}
          image={image}
          count={listings.length}
          zoomed={zoomed}
          onZoom={toggle}
          onLook={covers.lookAt}
          onFlag={flag}
          onEdit={edit}
          onClose={close}
        />
      )}
    </Board>
  );
}
