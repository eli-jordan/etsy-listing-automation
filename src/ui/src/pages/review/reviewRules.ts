import type { ReviewListing } from "../../api/batches";

/** The seller put it aside, or something keeps it from Etsy: the review doesn't come back to it by
 * itself. A flag on an image that has changed since holds nothing back. */
const isSetAside = (listing: ReviewListing) =>
  listing.flags.some((flag) => !flag.changed) || listing.blocked.length > 0;

/** Still to be looked at. An open setup question is asked while it is. */
const isWaiting = (listing: ReviewListing) => !listing.reviewed && !isSetAside(listing);

export const firstWaiting = (listings: readonly ReviewListing[]) => listings.find(isWaiting);
