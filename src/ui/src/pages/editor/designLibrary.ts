import { listListingDesigns } from "../../api/listings";
import type { ListingDesignSummary } from "../../types";

export const NO_DESIGNS: ListingDesignSummary[] = [];

/** The design library; empty when it can't be read. */
export const loadLibrary = () => listListingDesigns().catch(() => NO_DESIGNS);
