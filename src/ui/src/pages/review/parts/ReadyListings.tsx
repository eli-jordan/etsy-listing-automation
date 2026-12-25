import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import type { ReviewListing } from "../../../api/batches";
import { EmptyThumb } from "../../../components/ui/EmptyState";
import { galleryPicture, type PictureSize } from "../../../media";
import { useIsPhone } from "../../../phone/usePhone";
import { words } from "../../../words";
import { arranged, isVideo } from "../images";
import { GrowingPicture } from "./GrowingPicture";
import { usePicture } from "./usePicture";

function First({ listing, side }: { listing: ReviewListing; side: number }) {
  const { first } = arranged(listing);
  const url = (size: PictureSize) => (first ? galleryPicture(listing, first.entry, { size }) : "");
  const picture = usePicture(url("tile"));
  // Only a clip is first when the gallery has nothing else, and it has no small picture.
  if (!first || isVideo(first) || picture.failed)
    return <EmptyThumb className="size-full rounded-[8px]" />;
  return (
    <GrowingPicture
      picture={picture}
      watch={null}
      alt=""
      fit="cover"
      print={null}
      larger={{ url: url("editor"), from: "tile", side }}
    />
  );
}

const LAPTOP = { text: "text-md", name: "truncate leading-[21px]" };
const PHONE = { text: "text-xs", name: "line-clamp-2 leading-[1.35]" };

/** The approved listings, by first image and name. A press opens one. */
export function ReadyListings({
  listings,
  side,
  signed,
  onGo,
  className,
}: {
  listings: readonly ReviewListing[];
  /** A picture's width in CSS pixels. */
  side: number;
  /** Each says that it is approved, which one heading says for all when nothing else is there. */
  signed: boolean;
  onGo: (row: string) => void;
  /** Its columns and the room between them. */
  className: string;
}) {
  const { text, name } = useIsPhone() ? PHONE : LAPTOP;
  return (
    <ul aria-label="Approved" className={`m-0 grid list-none content-start p-0 ${className}`}>
      {listings.map((listing) => (
        <li key={listing.row}>
          <button
            type="button"
            title={`Open ${words(listing.name)}`}
            onClick={() => onGo(listing.row)}
            className={`group block w-full cursor-pointer border-0 bg-transparent p-0 text-left font-body text-text ${text}`}
          >
            <span className="relative mb-[7px] block aspect-square">
              <span className="block size-full overflow-hidden rounded-[8px] bg-surface group-hover:[box-shadow:0_0_0_3px_var(--color-accent)]">
                <First listing={listing} side={side} />
              </span>
              {signed && (
                <span
                  aria-hidden="true"
                  className="absolute -right-[5px] -bottom-[5px] grid size-[25px] place-items-center rounded-[50%] border-2 border-solid border-bg bg-accent-2-700 text-[13px] text-[#fff]"
                >
                  <CheckIcon weight="bold" />
                </span>
              )}
            </span>
            <span className={`block ${name}`}>{words(listing.name)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
