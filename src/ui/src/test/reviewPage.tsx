import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect } from "vitest";
import type { ReviewListing } from "../api/batches";
import { ReviewPage } from "../pages/review/ReviewPage";
import { queryClient } from "../shell/query";
import { lookedAt, serveBatch } from "./review";
import { renderAt } from "./router";

/** Opens the review at a listing, by its name, with every picture there and the listing looked at.
 * Needs `vi.useFakeTimers`. */
export async function openReview(listings: ReviewListing[], at = listings[0]?.name) {
  const batch = serveBatch(listings);
  const { router } = renderAt(`/batches/spring/review/row-${at}`, {
    "/batches/:id": <p>the batch page</p>,
    "/batches/:id/review/:row?": <ReviewPage />,
    "/listings/:name/:section?": <p>the editor</p>,
  });
  await screen.findByRole("heading", { name: "Cottage & trail, spring" });
  await lookedAt();
  return { ...batch, router };
}

export const press = (key: string, init = {}) => fireEvent.keyDown(document.body, { key, ...init });

/** Every write has its answer. One still out when a test ends changes the same row in the next. */
export const allSaved = () => waitFor(() => expect(queryClient.isMutating()).toBe(0));
