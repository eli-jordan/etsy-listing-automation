import { fireEvent, screen } from "@testing-library/react";
import type { ReviewListing } from "../api/batches";
import { ReviewPage } from "../pages/review/ReviewPage";
import { lookedAt, serveBatch } from "./review";
import { renderAt } from "./router";

/** Opens the review at a listing, by its name, with every picture there and the listing looked at.
 * Needs `vi.useFakeTimers`. */
export async function openReview(listings: ReviewListing[], at = listings[0]?.name) {
  const batch = serveBatch(listings);
  renderAt(`/batches/spring/review/row-${at}`, {
    "/batches/:id": <p>the batch page</p>,
    "/batches/:id/review/:row?": <ReviewPage />,
  });
  await screen.findByRole("heading", { name: "Cottage & trail, spring" });
  await lookedAt();
  return batch;
}

export const press = (key: string, init = {}) => fireEvent.keyDown(document.body, { key, ...init });
