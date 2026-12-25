import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import type { ReactNode } from "react";
import type { ReviewListing } from "../../../api/batches";
import { BackToBatch } from "../parts/BackToBatch";
import { needsOf } from "../reviewRules";

/** The top of a phone, clear of its notch: the way back, and what is on the page. */
export const PhoneHeader = ({
  batchUrl,
  title,
  children,
}: {
  batchUrl: string;
  title: string;
  children?: ReactNode;
}) => (
  <header className="grid flex-none grid-cols-[44px_minmax(0,1fr)_auto] items-center px-[8px] pt-[env(safe-area-inset-top)]">
    <BackToBatch url={batchUrl} className="size-[44px] text-[19px] text-text" />
    <h1 className="m-0 truncate py-[4px] [font:600_17px/44px_var(--font-heading)]">{title}</h1>
    {children}
  </header>
);

/** How far the batch is and what in it waits for the seller, which opens the whole of it. */
export function PhoneCount({
  listings,
  open,
  onOpen,
}: {
  listings: readonly ReviewListing[];
  open: boolean;
  onOpen: () => void;
}) {
  const approved = listings.filter((each) => each.reviewed).length;
  const needs = needsOf(listings);
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-haspopup="dialog"
      onClick={onOpen}
      className="flex min-h-[44px] cursor-pointer items-center gap-[6px] border-0 bg-transparent py-0 pr-[8px] pl-[2px] whitespace-nowrap text-ink-muted [font:500_var(--text-sm)/1.3_var(--font-body)]"
    >
      <span className="grid justify-items-end">
        <span>
          <b className="text-text">{approved}</b> of {listings.length} approved
        </span>
        {needs.short && <span className="font-semibold text-[#8a5f06]">{needs.short}</span>}
      </span>
      <CaretDownIcon weight="bold" className="text-[11px]" aria-hidden="true" />
    </button>
  );
}
