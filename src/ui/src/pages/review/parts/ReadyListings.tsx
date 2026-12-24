import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import type { ReviewListing } from "../../../api/batches";
import { EmptyThumb } from "../../../components/ui/EmptyState";
import { galleryPicture, type PictureSize } from "../../../media";
import { words } from "../../../words";
import { arranged } from "../images";
import { GrowingPicture } from "./GrowingPicture";
import { usePicture } from "./usePicture";

function First({ listing, side }: { listing: ReviewListing; side: number }) {
  const { first } = arranged(listing);
  const url = (size: PictureSize) => (first ? galleryPicture(listing, first.entry, { size }) : "");
  const picture = usePicture(url("tile"));
  // Only a clip is first when the gallery has nothing else, and it has no small picture.
  if (!first || first.kind === "video" || picture.failed)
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
  className: string;
}) {
  return (
    <ul
      aria-label="Approved"
      className={`m-0 grid list-none content-start gap-[16px] p-0 text-md ${className}`}
    >
      {listings.map((listing) => (
        <li key={listing.row}>
          <button
            type="button"
            title={`Open ${words(listing.name)}`}
            onClick={() => onGo(listing.row)}
            className="group block w-full cursor-pointer border-0 bg-transparent p-0 text-left font-body text-md text-text"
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
            <span className="block truncate leading-[21px]">{words(listing.name)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
