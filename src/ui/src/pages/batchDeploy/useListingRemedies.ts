import { useNavigate } from "react-router-dom";
import { client } from "../../api/client";
import { listingPath, patchListing } from "../../api/listings";
import type { Relink } from "../deploy/Callouts";
import type { DriftedField } from "../deploy/comparison";

/** The drawer's fixes for one listing's plan, each planning again once it is saved. */
export function useListingRemedies(
  planAgain: () => Promise<void>,
  onError: (message: string) => void,
) {
  const navigate = useNavigate();

  /** A listing deleted on Etsy: plan again to create it, or back to the editor, unlinked. */
  async function relink(listing: string, choice: Relink) {
    try {
      const body = { choice };
      await client.POST("/api/listings/{name}/deleted-on-etsy", { ...listingPath(listing), body });
    } catch (failure) {
      onError(failure instanceof Error ? failure.message : "The listing was not changed.");
      return;
    }
    if (choice === "recreate") await planAgain();
    else navigate(`/listings/${encodeURIComponent(listing)}`);
  }

  /** Pins Printify's placement in the listing, so the next plan leaves the design there. */
  async function pinPrintifyPlacement(listing: string, { placement }: DriftedField) {
    if (!placement) return;
    try {
      await patchListing(listing, {
        printify_placement: { [placement.designKey]: placement.values },
      });
    } catch {
      onError("Could not save Printify's placement to this listing. Try again.");
      return;
    }
    await planAgain();
  }

  return { relink, pinPrintifyPlacement };
}
