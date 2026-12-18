import { screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { fakeApi } from "../test/api";
import { deferred } from "../test/helpers";
import { fakeListings, listingDetail } from "../test/listings";
import { renderAt } from "../test/router";
import type { ListingDetail } from "../types";
import { ListingEditorPage } from "./ListingEditorPage";

const BESIDE = [
  "/api/templates",
  "/api/garment-profiles",
  "/api/listing-designs",
  "/api/listings/take-a-hike/batch",
];

it("asks for the tabs' catalogs while the listing itself is still loading", async () => {
  const listing = deferred<ListingDetail>();
  fakeListings().getListing.mockReturnValue(listing.promise);
  const api = fakeApi().otherwise(() => []);

  renderAt("/listings/take-a-hike", { "/listings/:name": <ListingEditorPage /> });

  await waitFor(() => {
    for (const path of BESIDE) expect(api.sent("GET", path)).toHaveLength(1);
  });
  expect(screen.getByRole("status")).toHaveTextContent("Loading");
  listing.resolve(listingDetail());
});
