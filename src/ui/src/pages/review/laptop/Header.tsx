import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { Link } from "react-router-dom";
import type { ReviewListing } from "../../../api/batches";
import { SetupLine } from "../parts/SetupLine";
import { needsOf } from "../reviewRules";
import type { Reviewing } from "../useReview";
import { Strip } from "./Strip";
import { WholeBatch } from "./WholeBatch";

/** How far the batch is and what in it waits for the seller, which opens the whole of it. */
function Count({
  listings,
  open,
  onOpen,
}: {
  listings: readonly ReviewListing[];
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const approved = listings.filter((each) => each.reviewed).length;
  const needs = needsOf(listings);
  // As wide as the longest it often says and as high as two lines, so nothing beside it moves.
  return (
    <button
      type="button"
      aria-expanded={open}
      title="See the whole batch, and the keys (?)"
      // The second click of a double click may have been meant for what lay over it.
      onClick={(event) => event.detail < 2 && onOpen(!open)}
      className="-mr-[10px] flex flex-none cursor-pointer items-center gap-[9px] rounded-[10px] border-0 bg-transparent px-[10px] py-[6px] text-ink-muted [font:400_var(--text-md)/1.3_var(--font-body)] hover:[background:var(--color-neutral-200)] aria-expanded:[background:var(--color-neutral-200)] max-[1360px]:gap-[6px] max-[1360px]:[font-size:var(--text-sm)]"
    >
      <span className="grid min-h-[calc(2.6em+1px)] w-[12.1em] content-start gap-[1px] text-right">
        <span>
          <b className="text-text">{approved}</b> of {listings.length} approved
        </span>
        {needs.short && (
          <span title={needs.all} className="truncate font-semibold text-[#8a5f06]">
            {needs.short}
          </span>
        )}
      </span>
      <CaretDownIcon
        weight="bold"
        className={`text-[11px] [transition:rotate_0.15s] ${open ? "[rotate:180deg]" : ""}`}
        aria-hidden="true"
      />
    </button>
  );
}

/* Its background stops short of the ring round an image in the wall's first row. */
const CREAM = "[background:linear-gradient(var(--color-bg)_0_0)_top/100%_calc(100%-3px)_no-repeat]";
/** As the rest of the page is under what is open over it. */
const DIMMED =
  "[background:linear-gradient(color-mix(in_srgb,var(--color-bg)_70%,rgb(32_30_29))_0_0)_top/100%_calc(100%-3px)_no-repeat]";

export function Header({
  reviewing: {
    review: { label, listings },
    canAsk,
    settle,
  },
  at,
  listing,
  batchUrl,
  onPoint,
  onGo,
  open,
  onOpen,
}: {
  reviewing: Reviewing;
  at: number;
  listing: ReviewListing;
  batchUrl: string;
  /** The amber part was pressed, whose question is in the foot. */
  onPoint: () => void;
  onGo: (row: string) => void;
  /** The whole batch is over the page. */
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  return (
    <header
      className={`sticky top-0 z-2 flex h-(--head) flex-none items-center gap-[16px] px-(--edge) whitespace-nowrap ${open ? DIMMED : CREAM}`}
    >
      <Link
        to={batchUrl}
        aria-label="Back to the batch"
        className="-mr-[6px] -ml-[10px] grid size-[36px] flex-none place-items-center rounded-[50%] text-[17px] text-ink-muted hover:bg-neutral-200"
      >
        <ArrowLeftIcon weight="bold" aria-hidden="true" />
      </Link>
      {/* As wide as the longest setup line, whatever this listing's says, so the strip stays put. */}
      <div className="min-w-0 flex-[1_0_550px] max-[1360px]:flex-[1_0_510px]">
        <h1 className="m-0 truncate text-lg leading-[1.15]">{label}</h1>
        <SetupLine
          setup={listing.setup}
          canAsk={(line) => !listing.reviewed && canAsk(listing, line)}
          onAsk={(line) => settle(listing, line, "ask")}
          onPoint={listing.reviewed ? null : onPoint}
        />
      </div>
      <Strip listings={listings} at={at} onGo={onGo} />
      <Count listings={listings} open={open} onOpen={onOpen} />
      {open && <WholeBatch listings={listings} at={at} onGo={onGo} onClose={() => onOpen(false)} />}
    </header>
  );
}
