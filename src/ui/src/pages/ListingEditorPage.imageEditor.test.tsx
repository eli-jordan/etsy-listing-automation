import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { fakeListings, listingDetail } from "../test/listings";
import { renderAt } from "../test/router";
import type { ListingDetail } from "../types";
import { ListingEditorPage } from "./ListingEditorPage";

/** The listing page under the desktop image editor: no tab draws behind the dialog, whose
 * pictures would queue the editor's own, and closing it lands on the Images tab as before. */

vi.mock("./editor/ImageEditorDialog", () => ({
  ImageEditorDialog: ({ onClose }: { onClose: () => void }) => (
    <div role="dialog" aria-label="Image editor">
      <button type="button" onClick={onClose}>
        Close
      </button>
    </div>
  ),
}));

const PAGE = "/listings/take-a-hike";

async function openOnEditor() {
  const entry = { id: "one", template: "flat-lay-01", colour: "black" };
  fakeListings().getListing.mockResolvedValue(
    listingDetail({ media: [entry] } as Partial<ListingDetail>),
  );
  const view = renderAt(`${PAGE}/images/one`, {
    "/listings/:name": <ListingEditorPage />,
    "/listings/:name/images/:entryId": <ListingEditorPage />,
  });
  await screen.findByRole("dialog", { name: "Image editor" });
  return view;
}

const editButton = () => document.getElementById("edit-one");

it("leaves the tab under the image editor unmounted", async () => {
  await openOnEditor();

  expect(screen.getByRole("tab", { name: /Images/, selected: true })).toBeInTheDocument();
  expect(editButton()).toBeNull();
  expect(document.querySelector("img[src*='scene-preview']")).toBeNull();
});

it("shows the Images tab again on close, its edit button focused", async () => {
  const { router } = await openOnEditor();

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await Promise.resolve();
  });

  await waitFor(() => expect(router.state.location.pathname).toBe(PAGE));
  expect(screen.queryByRole("dialog", { name: "Image editor" })).not.toBeInTheDocument();
  expect(screen.getByRole("tab", { name: /Images/, selected: true })).toBeInTheDocument();
  await waitFor(() => expect(editButton()).toHaveFocus());
});
