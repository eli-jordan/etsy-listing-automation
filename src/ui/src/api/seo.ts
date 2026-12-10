import { client, dataOrNull } from "./client";
import type { ListingProposal, ProposalResolutionPatch } from "../types";

/** The listing's cached AI proposal, or `null` when it has none. */
export function getListingProposal(name: string): Promise<ListingProposal | null> {
  return dataOrNull(client.GET("/api/listings/{name}/proposal", { params: { path: { name } } }));
}

/** Records the seller's choice on the proposal; `null` when that proposal is gone or was replaced
 * meanwhile (a 404 or 412). */
export function resolveListingProposal(
  name: string,
  patch: ProposalResolutionPatch,
): Promise<ListingProposal | null> {
  return dataOrNull(
    client.PATCH("/api/listings/{name}/proposal/resolution", {
      params: { path: { name } },
      body: patch,
    }),
    [404, 412],
  );
}
