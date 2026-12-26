import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { type ReactNode, useId, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { ErrorText } from "../../../components/ui/ErrorText";
import { useIsPhone } from "../../../phone/usePhone";
import { words } from "../../../words";
import { OVER_REVIEW } from "../../editor/wayBack";
import { useEditorLinks } from "../editorUrls";
import { describe } from "../images";
import { Board, newBoard, usePicturesOn } from "../pictureBoard";
import { refusalSays } from "../refusalSays";
import {
  answeredSays,
  type Card,
  type CardButton,
  type CardPicture,
  cardOf,
  hasFlag,
} from "../reviewRules";
import { CARD, type End } from "../useEnd";
import { useLasting } from "../useLasting";
import { HeldPicture } from "./HeldPicture";
import { Question } from "./Question";
import { Undo } from "./Undo";

const SLOW_MS = 300;

/** A picture and what is beside it. */
const COLUMNS =
  "grid grid-cols-[min(var(--held),52%)_minmax(0,1fr)] gap-[20px] group-data-[phone]/held:grid-rows-[auto_1fr] group-data-[phone]/held:gap-x-[14px] group-data-[phone]/held:gap-y-[10px] group-data-[phone]/held:[&>:first-child]:row-span-2";
/** What is beside the picture. On a phone that is the name and how it stands, and what there is to
 * press has the card's whole width under both. */
const BESIDE = "flex flex-col gap-[12px] group-data-[phone]/held:contents";
const WHOLE = "group-data-[phone]/held:col-span-full";
const RULE = "border-0 [border-top:1px_solid_var(--color-neutral-300)]";
const NEXT_ONE = `${RULE} pt-[14px]`;
const BUTTON = `btn min-h-[44px] justify-center gap-[8px] text-center ${WHOLE} group-data-[phone]/held:min-h-[48px] group-data-[phone]/held:rounded-[14px] group-data-[phone]/held:text-[16px]`;
const WAITS =
  "border-0 [background:var(--color-neutral-200)] font-medium text-ink-soft hover:[background:var(--color-neutral-300)]!";
const QUIET =
  "btn-quiet m-0 px-0 py-[2px] group-data-[phone]/held:min-h-[44px] group-data-[phone]/held:w-full group-data-[phone]/held:justify-center";

/** A line that says how it stands, with its sign before it. */
function Standing({
  sign,
  says,
  className = "group-data-[phone]/held:col-start-2",
  children,
}: {
  sign: ReactNode;
  says: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <p
      className={`m-0 grid grid-cols-[22px_1fr] content-start items-center leading-[1.45] text-ink-muted ${className}`}
    >
      {sign}
      <b className="text-[16px] text-text">{says}</b>
      <span className="col-start-2 [overflow-wrap:anywhere]">{children}</span>
    </p>
  );
}

const AMBER = "text-[16px] text-[#a87408]";
const SIGNS: Record<CardPicture["state"], ReactNode> = {
  flagged: <FlagIcon weight="fill" className={AMBER} aria-hidden="true" />,
  changed: <CheckIcon weight="bold" className="text-accent-2-700" aria-hidden="true" />,
  unflagged: <CheckIcon weight="bold" className="text-accent-2-700" aria-hidden="true" />,
  fine: <CheckIcon weight="bold" className="text-accent-2-700" aria-hidden="true" />,
};

interface OfImage {
  listing: ReviewListing;
  picture: CardPicture;
  end: End;
}

/** Where one of its images is edited. */
function useImageEditor(listing: ReviewListing, { id, editable }: ReviewImage) {
  const editor = useEditorLinks(listing, id);
  return (editable && editor.image) || editor.full;
}

/** The main thing to do about a flagged image. */
function MendImage({ listing, picture: { image, state }, end }: OfImage) {
  const to = useImageEditor(listing, image);
  if (state !== "flagged") return null;
  return (
    <Link to={to} state={OVER_REVIEW} onClick={end.onLink} className={`${BUTTON} btn-primary`}>
      {image.editable ? (
        <>
          <PencilSimpleIcon weight="bold" aria-hidden="true" /> Edit this image
        </>
      ) : (
        <>
          Open in full editor <ArrowSquareOutIcon weight="bold" aria-hidden="true" />
        </>
      )}
    </Link>
  );
}

/** What else can be done about an image: say that nothing was wrong, or edit it once more. */
function ImageOffers({ listing, picture: { image, state }, end }: OfImage) {
  const to = useImageEditor(listing, image);
  const isFlagged = state === "flagged";
  return (
    <>
      {state === "changed" && (
        <Link to={to} state={OVER_REVIEW} onClick={end.onLink} className={`${QUIET} self-start`}>
          {image.editable ? "Edit again" : "Open in full editor"}
        </Link>
      )}
      {(isFlagged || state === "unflagged") && (
        // One button for both, so it still has the focus after a press.
        <button
          type="button"
          title={isFlagged ? "On second look it is fine" : undefined}
          onClick={() => end.once(() => end.reviewing.flag(listing, image.id, !isFlagged))}
          className={`${QUIET} self-start`}
        >
          {isFlagged ? "Remove flag" : "Put the flag back"}
        </button>
      )}
    </>
  );
}

/** The one button of a card without a flag. */
function CardMain({
  listing,
  button: { does, words },
  field,
  end,
  onPick,
}: {
  listing: ReviewListing;
  button: CardButton;
  field: NonNullable<Card["trouble"]>["field"];
  end: End;
  /** The question has to be answered first. */
  onPick: () => void;
}) {
  const editor = useEditorLinks(listing, null);
  const slow = useLasting(does === null && words === "Approve", SLOW_MS);
  if (does === "write" || does === "editor") {
    const write = `${end.batchUrl}/review/${listing.row}?write=${field}`;
    return (
      <Link
        to={does === "write" ? write : editor.full}
        replace={does === "write"}
        state={does === "write" ? undefined : OVER_REVIEW}
        onClick={end.onLink}
        className={`${BUTTON} btn-primary`}
      >
        {does === "write" && <PencilSimpleIcon weight="bold" aria-hidden="true" />}
        {words}
        {does === "editor" && <ArrowSquareOutIcon weight="bold" aria-hidden="true" />}
      </Link>
    );
  }
  const press = {
    approve: () => end.onceOn(listing, () => end.reviewing.approve(listing, true)),
    pick: onPick,
  };
  return (
    <button
      type="button"
      aria-disabled={does !== "approve" || undefined}
      onClick={does === null ? undefined : press[does]}
      className={`${BUTTON} ${does === "approve" ? "btn-primary" : WAITS}`}
    >
      {does === "approve" && <CheckIcon weight="bold" aria-hidden="true" />}
      {slow ? "Loading images" : words}
    </button>
  );
}

/** What there is to do about the listing itself, once no image of it is flagged. */
function ListingOffers({ listing, card, end }: { listing: ReviewListing; card: Card; end: End }) {
  const { reviewing } = end;
  const [pointed, setPointed] = useState(0);
  const navigate = useNavigate();
  const editor = useEditorLinks(listing, null);
  const { line, trouble, button } = card;
  // Its images come before its approval, and after anything else there is to do.
  const isUnseen = ({ does }: CardButton) =>
    (does === "approve" || does === null) &&
    end.isUnseen(
      listing,
      card.pictures.map(({ image }) => image),
    );
  const answered = line ? undefined : reviewing.answeredOn(listing);
  return (
    <>
      {trouble && (
        <Standing
          sign={<WarningIcon weight="fill" className={AMBER} aria-hidden="true" />}
          says={trouble.says}
          className={WHOLE}
        >
          {trouble.why.join(" ")}
        </Standing>
      )}
      {line && (
        <Question
          key={line.part}
          on="card"
          line={line}
          batchs={reviewing.review.setup[line.part]}
          editor={editor.full}
          pointed={pointed}
          onAnswer={({ does }) =>
            end.onceOn(listing, () => {
              if (does === "editor") void navigate(editor.full, { state: OVER_REVIEW });
              else reviewing.settle(listing, line, does);
            })
          }
        />
      )}
      {answered && (
        <p
          role="status"
          className={`m-0 flex items-center gap-[8px] text-md text-ink-muted ${WHOLE}`}
        >
          <Undo
            says={answeredSays(answered)}
            onUndo={() => end.onceOn(listing, () => reviewing.settle(listing, answered, "ask"))}
          />
        </p>
      )}
      {button && isUnseen(button) && (
        <Link
          to={`${end.batchUrl}/review/${listing.row}`}
          replace
          onClick={end.onLink}
          className={`${BUTTON} btn-primary`}
        >
          See all images
        </Link>
      )}
      {button && !isUnseen(button) && (
        <CardMain
          listing={listing}
          button={button}
          field={trouble?.field ?? null}
          end={end}
          onPick={() => setPointed((times) => times + 1)}
        />
      )}
    </>
  );
}

function SeeListing({ listing, end }: { listing: ReviewListing; end: End }) {
  const flagged = listing.images.find(({ id }) => hasFlag(listing, id));
  const look = flagged ? `?image=${encodeURIComponent(flagged.id)}` : "";
  return (
    <Link
      to={`${end.batchUrl}/review/${listing.row}${look}`}
      replace
      onClick={end.onLink}
      className={`${QUIET} self-start justify-self-start`}
    >
      See the listing
    </Link>
  );
}

/** What stands for the images of a listing that has none, or whose file can't be read. */
const NoImages = () => (
  <div className="grid aspect-square place-items-center rounded-[10px] bg-surface text-md text-ink-muted">
    No images yet
  </div>
);

/** A listing that isn't approved: the images it is judged by, what is wrong and what to press for
 * that. */
export function HeldCard({ listing, end }: { listing: ReviewListing; end: End }) {
  const isPhone = useIsPhone();
  const [board] = useState(newBoard);
  const name = useId();
  const card = cardOf(listing, usePicturesOn(board), end.reviewing.unflaggedOn(listing));
  const { pictures } = card;
  const refusal = end.reviewing.refusals.find(({ row }) => row === listing.row);
  const heading = (
    <h3 id={name} className="m-0 text-xl leading-[1.15] [overflow-wrap:anywhere]">
      {words(listing.name)}
    </h3>
  );
  const isOne = pictures.length < 2;
  // Something quiet stands beside *See the listing*.
  const hasOther = pictures.some(({ state }) => state !== "fine");
  const offers = (
    <>
      <ListingOffers listing={listing} card={card} end={end} />
      {refusal && <ErrorText className={WHOLE}>{refusalSays(refusal, true)}</ErrorText>}
    </>
  );
  const foot = isOne && (
    <div className={`mt-auto flex ${hasOther ? "" : WHOLE}`}>
      <SeeListing listing={listing} end={end} />
    </div>
  );
  return (
    <Board value={board}>
      <article
        {...{ [CARD]: listing.row }}
        data-phone={isPhone || undefined}
        tabIndex={-1}
        aria-labelledby={name}
        className="group/held grid grid-cols-[minmax(0,1fr)] gap-[14px] rounded-[18px] p-[16px] data-phone:pb-[10px] [background:var(--color-neutral-100)] [box-shadow:var(--shadow-sm)]"
      >
        {pictures.length === 0 && (
          <div className={COLUMNS}>
            <NoImages />
            <div className={BESIDE}>
              {heading}
              {offers}
              {foot}
            </div>
          </div>
        )}
        {pictures.map((picture, at) => (
          <div
            key={picture.image.id}
            role="group"
            aria-label={describe(picture.image)}
            className={`${COLUMNS} ${at > 0 ? NEXT_ONE : ""}`}
          >
            <HeldPicture
              listing={listing}
              image={picture.image}
              onLarge={() => end.once(() => end.onLarge(listing, picture.image))}
            />
            <div className={BESIDE}>
              {at === 0 && heading}
              {picture.says && (
                <Standing sign={SIGNS[picture.state]} says={picture.says}>
                  {describe(picture.image)}
                </Standing>
              )}
              <MendImage listing={listing} picture={picture} end={end} />
              {at === pictures.length - 1 && offers}
              <ImageOffers listing={listing} picture={picture} end={end} />
              {foot}
            </div>
          </div>
        ))}
        {!isOne && (
          <div className={`${COLUMNS} ${RULE} pt-[10px]`}>
            <span className="col-start-2 group-data-[phone]/held:col-span-full">
              <SeeListing listing={listing} end={end} />
            </span>
          </div>
        )}
      </article>
    </Board>
  );
}
