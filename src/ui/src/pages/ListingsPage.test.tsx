import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation, useParams } from "react-router-dom";
import * as listingsApi from "../api/listings";
import * as ordersApi from "../api/orders";
import * as runsApi from "../api/runs";
import type { ListingDetail, ListingSummary } from "../types";
import { runSummary } from "../test/helpers";
import { orderRow } from "../test/orders";
import { ListingsPage } from "./ListingsPage";
import { resetLoadedListingsForTests } from "./loadedListings";

function Probe({ label }: { label: string }) {
  return <p>{`${label} ${useLocation().search}`}</p>;
}

function EditorStub() {
  const { name } = useParams();
  return <p>editor for {name}</p>;
}

function summary(over: Partial<ListingSummary> & { name: string }): ListingSummary {
  return {
    garment_profile: "comfort-colors-1717",
    design: "take-a-hike",
    colour_count: 2,
    kind: "stock",
    status: "draft",
    issue_counts: { block: 0, warn: 0 },
    gestures: [],
    ...over,
  };
}

/* A listing's name appears twice in its row -- once as the link, once inside
   the hover card -- so every query for "the row for X" goes through the link,
   which is unique and is the affordance a user actually clicks. */
const findRowLink = (name: string) => screen.findByRole("button", { name });
const queryRowLink = (name: string) => screen.queryByRole("button", { name });

function rowFor(name: string): HTMLElement {
  const row = screen.getByRole("button", { name }).closest("tr");
  if (row === null) throw new Error(`no row for ${name}`);
  return row;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/listings"]}>
      <Routes>
        <Route path="/listings" element={<ListingsPage />} />
        <Route path="/listings/deploy/:runId" element={<p>batch review route</p>} />
        <Route path="/listings/new" element={<Probe label="new-listing page" />} />
        <Route path="/orders" element={<Probe label="orders page" />} />
        <Route path="/listings/:name" element={<EditorStub />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  resetLoadedListingsForTests();
});

beforeEach(() => {
  vi.spyOn(runsApi, "currentWorkspaceRun").mockResolvedValue(null);
});

describe("ListingsPage", () => {
  it("mounts the batch candidate control and navigates to a fresh workspace plan", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "new-shirt", status: "draft", etsy_listing_id: null }),
      summary({ name: "dirty-shirt", status: "dirty" }),
    ]);
    vi.spyOn(runsApi, "createRun").mockResolvedValue({
      kind: "created",
      run: {
        id: "batch-1",
        kind: "plan",
        scope: "workspace",
        listings: ["dirty-shirt", "new-shirt"],
        phase: "queued",
        seen: false,
        reviewed_run_id: null,
        created_at: "2026-09-21T10:00:00Z",
        publish: false,
        waiting_for_backup: false,
      },
    });
    renderPage();

    const deploy = await screen.findByRole("button", { name: /Deploy changes/ });
    expect(deploy).toHaveAccessibleName("Deploy changes: 1 to add, 1 to edit");
    fireEvent.click(deploy);

    await waitFor(() =>
      expect(runsApi.createRun).toHaveBeenCalledWith({
        kind: "plan",
        scope: "workspace",
        publish: false,
      }),
    );
    expect(await screen.findByText("batch review route")).toBeInTheDocument();
  });

  it("opens the workspace run named by a conflict instead of retrying", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([summary({ name: "new-shirt" })]);
    vi.spyOn(runsApi, "createRun").mockResolvedValue({ kind: "conflict", activeRun: "batch-2" });
    vi.spyOn(runsApi, "getRun").mockResolvedValue({
      id: "batch-2",
      kind: "plan",
      scope: "workspace",
      listings: ["new-shirt"],
      phase: "planning",
      seen: false,
      reviewed_run_id: null,
      created_at: "2026-09-21T10:00:00Z",
      publish: false,
      waiting_for_backup: false,
      events: [],
    });
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /Deploy changes/ }));

    await waitFor(() => expect(screen.getByText("batch review route")).toBeInTheDocument());
    expect(runsApi.getRun).toHaveBeenCalledWith("batch-2");
  });

  it.each([
    ["planning", "Planning… · View batch progress →"],
    ["applying", "Deploying… · View batch progress →"],
  ] as const)("offers to reattach to a workspace run in %s", async (phase, label) => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([summary({ name: "new-shirt" })]);
    vi.spyOn(runsApi, "currentWorkspaceRun").mockResolvedValue(
      runSummary({
        id: "batch-3",
        kind: phase === "applying" ? "apply" : "plan",
        scope: "workspace",
        listings: ["new-shirt"],
        phase,
        reviewed_run_id: phase === "applying" ? "batch-plan" : null,
      }),
    );
    renderPage();

    expect(await screen.findByRole("button", { name: label })).toBeInTheDocument();
  });

  it.each([
    ["applied", "Deployed ✓ · View batch result →"],
    ["failed", "Deploy failed · View batch result →"],
    ["stale", "Deploy failed · View batch result →"],
  ] as const)("surfaces an unseen workspace %s result", async (phase, label) => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([summary({ name: "new-shirt" })]);
    vi.spyOn(runsApi, "currentWorkspaceRun").mockResolvedValue({
      id: "batch-4",
      kind: "apply",
      scope: "workspace",
      listings: ["new-shirt"],
      phase,
      seen: false,
      reviewed_run_id: "batch-plan",
      created_at: "2026-09-21T10:00:00Z",
      publish: false,
      waiting_for_backup: false,
    });
    renderPage();

    expect(await screen.findByRole("button", { name: label })).toBeInTheDocument();
  });

  it("lists every listing with its garment and status", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "take-a-hike", status: "draft" }),
      summary({ name: "wildflower-crew", status: "live" }),
    ]);

    renderPage();

    await findRowLink("take-a-hike");
    expect(await findRowLink("wildflower-crew")).toBeInTheDocument();
    expect(screen.getAllByText("comfort-colors-1717").length).toBeGreaterThan(0);
  });

  it("shows the listing's own artwork on its row", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "take-a-hike", design: "mountain-sunset" }),
    ]);
    renderPage();
    await findRowLink("take-a-hike");

    // Queried by tag, not by role: the thumbnail is decorative (`alt=""`,
    // the row's name is right beside it), so it deliberately has no role.
    expect(rowFor("take-a-hike").querySelector("img")).toHaveAttribute(
      "src",
      "/api/listing-designs/mountain-sunset/thumbnail",
    );
  });

  it("falls back to a placeholder when no single design stands for the listing", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "two-inks", design: null }),
    ]);
    renderPage();
    await findRowLink("two-inks");

    expect(rowFor("two-inks").querySelector("img")).toBeNull();
  });

  it("carries a detail card with what the row itself has no column for", async () => {
    /* Revealed on hover by CSS alone (no JS state), so what is asserted here
       is that the card's *content* is on the row -- the artwork, the garment
       and the colour count the table has no column for. That it appears on
       hover is a CSS rule, checked in the browser layer. */
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "take-a-hike", colour_count: 4, status: "live" }),
    ]);
    renderPage();
    await findRowLink("take-a-hike");

    const card = rowFor("take-a-hike").querySelector(".listing-popup");
    expect(card).not.toBeNull();
    expect(within(card as HTMLElement).getByText("4 colours")).toBeInTheDocument();
    expect(within(card as HTMLElement).getByText("comfort-colors-1717")).toBeInTheDocument();
    expect(within(card as HTMLElement).getByText("Live")).toBeInTheDocument();
  });

  it("says «1 colour» rather than «1 colours» on a single-colour listing", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "mono", colour_count: 1 }),
    ]);
    renderPage();
    await findRowLink("mono");

    const card = rowFor("mono").querySelector(".listing-popup");
    expect(within(card as HTMLElement).getByText("1 colour")).toBeInTheDocument();
  });

  it("links a row's open-on menu at the listing and product themselves", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({
        name: "live-one",
        status: "live",
        etsy_listing_id: 4572960161,
        printify_product_id: "6aa332559f8d2ff30103b4c9",
      }),
    ]);
    renderPage();
    await findRowLink("live-one");

    fireEvent.click(
      within(rowFor("live-one")).getByRole("button", { name: "Open in Etsy or Printify" }),
    );

    expect(within(rowFor("live-one")).getByRole("link", { name: /Open in Etsy/ })).toHaveAttribute(
      "href",
      "https://www.etsy.com/your/shops/me/listing-editor/edit/4572960161",
    );
    expect(
      within(rowFor("live-one")).getByRole("link", { name: /Open in Printify/ }),
    ).toHaveAttribute("href", "https://printify.com/app/product-details/6aa332559f8d2ff30103b4c9");
  });

  it("closes the open-on menu when clicking away", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "live-one", status: "live", etsy_listing_id: 555 }),
    ]);
    renderPage();
    await findRowLink("live-one");

    fireEvent.click(
      within(rowFor("live-one")).getByRole("button", { name: "Open in Etsy or Printify" }),
    );
    expect(within(rowFor("live-one")).getByRole("link", { name: /Open in Etsy/ })).toBeVisible();

    fireEvent.mouseDown(document.body);
    expect(
      within(rowFor("live-one")).queryByRole("link", { name: /Open in Etsy/ }),
    ).not.toBeInTheDocument();
  });

  it("offers no open menu on a row with nothing to open", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "draft-one", status: "draft" }),
    ]);
    renderPage();
    await findRowLink("draft-one");

    expect(
      within(rowFor("draft-one")).queryByRole("button", { name: "Open in Etsy or Printify" }),
    ).not.toBeInTheDocument();
  });

  it("shows a block-issue badge on a row that has one", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "broken-listing", issue_counts: { block: 2, warn: 0 } }),
    ]);
    renderPage();
    await findRowLink("broken-listing");
    expect(within(rowFor("broken-listing")).getByText("2")).toBeInTheDocument();
  });

  it("filters by the status dropdown", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "draft-one", status: "draft" }),
      summary({ name: "deployed-one", status: "deployed" }),
      summary({ name: "live-one", status: "live" }),
      summary({ name: "dirty-one", status: "dirty" }),
    ]);
    renderPage();
    await findRowLink("draft-one");

    const filter = screen.getByRole("combobox", { name: "Status" });
    fireEvent.change(filter, { target: { value: "live" } });
    expect(queryRowLink("draft-one")).not.toBeInTheDocument();
    expect(queryRowLink("live-one")).toBeInTheDocument();

    fireEvent.change(filter, { target: { value: "dirty" } });
    expect(queryRowLink("live-one")).not.toBeInTheDocument();
    expect(queryRowLink("dirty-one")).toBeInTheDocument();
  });

  it("filters by the search box", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "take-a-hike" }),
      summary({ name: "wildflower-crew" }),
    ]);
    renderPage();
    await findRowLink("take-a-hike");

    fireEvent.change(screen.getByPlaceholderText("Search listings…"), {
      target: { value: "wild" },
    });

    expect(queryRowLink("take-a-hike")).not.toBeInTheDocument();
    expect(queryRowLink("wildflower-crew")).toBeInTheDocument();
  });

  it("navigates to the editor when a listing row is clicked", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([summary({ name: "take-a-hike" })]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "take-a-hike" }));

    await waitFor(() => expect(screen.getByText("editor for take-a-hike")).toBeInTheDocument());
  });

  it("says nothing about an empty table until the list has loaded", async () => {
    let answer: (listings: ListingSummary[]) => void = () => {};
    vi.spyOn(listingsApi, "listListings").mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderPage();

    expect(screen.queryByText("No listings match.")).not.toBeInTheDocument();
    expect(screen.queryByText(/shown$/)).not.toBeInTheDocument();

    answer([]);
    expect(await screen.findByText("No listings match.")).toBeInTheDocument();
    expect(screen.getByText("0 shown")).toBeInTheDocument();
  });

  it("draws the last loaded list at once on returning, then refreshes it", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([summary({ name: "take-a-hike" })]);
    const first = renderPage();
    await findRowLink("take-a-hike");
    first.unmount();

    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "take-a-hike" }),
      summary({ name: "wildflower-crew" }),
    ]);
    renderPage();

    expect(queryRowLink("take-a-hike")).toBeInTheDocument();
    expect(await findRowLink("wildflower-crew")).toBeInTheDocument();
  });

  it("reports a status message when the list fails to load", async () => {
    vi.spyOn(listingsApi, "listListings").mockRejectedValue(new Error("network"));
    renderPage();
    await waitFor(() => expect(screen.getByText("failed to load listings")).toBeInTheDocument());
  });

  it("puts lifecycle buttons in the rightmost column", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "draft-one", gestures: ["delete"] }),
      summary({ name: "live-one", status: "live", gestures: ["retire"] }),
    ]);
    renderPage();
    await findRowLink("draft-one");

    const deleteBtn = within(rowFor("draft-one")).getByRole("button", { name: "Delete" });
    const retireBtn = within(rowFor("live-one")).getByRole("button", { name: "Retire" });
    expect(deleteBtn.closest("td")).toHaveClass("listings__actions");
    expect(retireBtn.closest("td")).toHaveClass("listings__actions");
    expect(rowFor("draft-one").querySelector("td:last-child")).toBe(deleteBtn.closest("td"));
  });

  it("confirms before deleting and skips when cancelled", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "draft-one", gestures: ["delete"] }),
    ]);
    const del = vi.spyOn(listingsApi, "deleteListing").mockResolvedValue(null);
    renderPage();
    fireEvent.click(
      within(await findRowLink("draft-one").then(() => rowFor("draft-one"))).getByRole("button", {
        name: "Delete",
      }),
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAccessibleName("Are you sure you want to delete draft-one?");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(del).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("deletes after confirm", async () => {
    vi.spyOn(listingsApi, "listListings")
      .mockResolvedValueOnce([summary({ name: "draft-one", gestures: ["delete"] })])
      .mockResolvedValueOnce([]);
    const del = vi.spyOn(listingsApi, "deleteListing").mockResolvedValue(null);
    renderPage();
    fireEvent.click(
      within(await findRowLink("draft-one").then(() => rowFor("draft-one"))).getByRole("button", {
        name: "Delete",
      }),
    );
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(del).toHaveBeenCalledWith("draft-one"));
  });

  it("labels a remote draft Mark for deletion, with collapsed details", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({
        name: "deployed-one",
        status: "deployed",
        gestures: ["delete"],
        etsy_listing_id: 4572960161,
        printify_product_id: "6aa332559f8d2ff30103b4c9",
      }),
    ]);
    renderPage();
    fireEvent.click(
      within(await findRowLink("deployed-one").then(() => rowFor("deployed-one"))).getByRole(
        "button",
        { name: "Mark for deletion" },
      ),
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAccessibleName("Are you sure you want to mark deployed-one for deletion?");
    const details = dialog.querySelector("details");
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute("open");
    fireEvent.click(within(dialog).getByText("Details"));
    expect(details).toHaveAttribute("open");
    expect(dialog).toHaveTextContent("pending-delete");
  });

  it("explains a never-pushed wipe behind collapsed details", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "draft-one", gestures: ["delete"] }),
    ]);
    renderPage();
    fireEvent.click(
      within(await findRowLink("draft-one").then(() => rowFor("draft-one"))).getByRole("button", {
        name: "Delete",
      }),
    );
    const dialog = screen.getByRole("dialog");
    const details = dialog.querySelector("details");
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute("open");
    fireEvent.click(within(dialog).getByText("Details"));
    expect(details).toHaveAttribute("open");
    expect(dialog).toHaveTextContent("removed now");
  });

  it("marks for deletion after confirm", async () => {
    vi.spyOn(listingsApi, "listListings")
      .mockResolvedValueOnce([
        summary({
          name: "deployed-one",
          status: "deployed",
          gestures: ["delete"],
          etsy_listing_id: 1,
        }),
      ])
      .mockResolvedValueOnce([
        summary({ name: "deployed-one", status: "pending-delete", gestures: ["cancel"] }),
      ]);
    const del = vi
      .spyOn(listingsApi, "deleteListing")
      .mockResolvedValue(
        summary({ name: "deployed-one", status: "pending-delete", gestures: ["cancel"] }),
      );
    renderPage();
    fireEvent.click(
      within(await findRowLink("deployed-one").then(() => rowFor("deployed-one"))).getByRole(
        "button",
        { name: "Mark for deletion" },
      ),
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Mark for deletion" }),
    );
    await waitFor(() => expect(del).toHaveBeenCalledWith("deployed-one"));
  });

  it("puts an undo control next to pending-delete instead of a Cancel button", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({
        name: "deployed-one",
        status: "pending-delete",
        gestures: ["cancel"],
        etsy_listing_id: 1,
        printify_product_id: "abc",
      }),
    ]);
    const patch = vi.spyOn(listingsApi, "patchListing").mockResolvedValue({} as ListingDetail);
    renderPage();
    await findRowLink("deployed-one");

    expect(within(rowFor("deployed-one")).queryByRole("button", { name: "Cancel" })).toBeNull();
    const undo = within(rowFor("deployed-one")).getByRole("button", {
      name: "Undo mark for delete",
    });
    expect(within(rowFor("deployed-one")).getByText("Undo mark for delete")).toBeInTheDocument();
    expect(undo.closest("td")).not.toHaveClass("listings__actions");

    fireEvent.click(undo);
    await waitFor(() => expect(patch).toHaveBeenCalledWith("deployed-one", { lifecycle: null }));
  });

  it("explains the status badge in a hover hint", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "draft-one", status: "draft" }),
    ]);
    renderPage();
    await findRowLink("draft-one");
    expect(
      within(rowFor("draft-one")).getAllByText(
        "Never applied, or edited since the last apply and not yet on Etsy",
      ).length,
    ).toBeGreaterThan(0);
  });

  it("retires without a confirm dialog", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "live-one", status: "live", gestures: ["retire"] }),
    ]);
    const patch = vi.spyOn(listingsApi, "patchListing").mockResolvedValue({} as ListingDetail);
    renderPage();
    fireEvent.click(
      within(await findRowLink("live-one").then(() => rowFor("live-one"))).getByRole("button", {
        name: "Retire",
      }),
    );
    await waitFor(() => expect(patch).toHaveBeenCalledWith("live-one", { lifecycle: "retired" }));
  });

  it("offers retire and renew when Etsy paused us", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([
      summary({ name: "paused", status: "inactive", gestures: ["retire", "renew"] }),
    ]);
    renderPage();
    await findRowLink("paused");
    expect(within(rowFor("paused")).getByRole("button", { name: "Retire" })).toBeInTheDocument();
    expect(within(rowFor("paused")).getByRole("button", { name: "Renew" })).toBeInTheDocument();
  });

  it("+ New listing opens a menu: Stock listing opens the new-listing page", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "+ New listing" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: /Custom design listing/ })).toHaveTextContent(
      "Buyer sends a photo, you send a proof",
    );
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Stock listing/ }));

    expect(await screen.findByText("new-listing page")).toBeInTheDocument();
  });

  it("Custom design listing opens a custom draft", async () => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "+ New listing" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Custom design listing/ }));

    expect(await screen.findByText("new-listing page ?kind=custom")).toBeInTheDocument();
  });
});

describe("custom listings on the Listings page", () => {
  const ROWS = [
    summary({ name: "Western Pet Portrait Tee", kind: "custom", status: "dirty" }),
    summary({ name: "Camp Coffee Tee", status: "live" }),
    summary({ name: "Metal Pet Tee", kind: "custom", status: "live" }),
  ];

  beforeEach(() => {
    vi.spyOn(listingsApi, "listListings").mockResolvedValue(ROWS);
    vi.spyOn(ordersApi, "listOrders").mockResolvedValue({
      needs_you: 2,
      synced_at: null,
      extension_alert: null,
      orders: [
        orderRow({ receipt: 1, listing: "Western Pet Portrait Tee", group: "needs_you" }),
        orderRow({ receipt: 2, listing: "Western Pet Portrait Tee", group: "needs_you" }),
        orderRow({ receipt: 3, listing: "Western Pet Portrait Tee", group: "waiting" }),
        orderRow({ receipt: 4, listing: "Western Pet Portrait Tee", group: "waiting" }),
        orderRow({ receipt: 5, listing: "Western Pet Portrait Tee", group: "done" }),
      ],
    });
  });

  it("tags custom listings Custom", async () => {
    renderPage();
    await findRowLink("Camp Coffee Tee");
    expect(within(rowFor("Western Pet Portrait Tee")).getByText("Custom")).toBeInTheDocument();
    expect(within(rowFor("Camp Coffee Tee")).queryByText("Custom")).toBeNull();
  });

  it("filters by kind", async () => {
    renderPage();
    await findRowLink("Camp Coffee Tee");
    const kind = screen.getByLabelText("Kind");
    expect(
      within(kind)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["All kinds", "Stock", "Custom designs"]);

    fireEvent.change(kind, { target: { value: "custom" } });
    expect(queryRowLink("Camp Coffee Tee")).toBeNull();
    expect(queryRowLink("Metal Pet Tee")).toBeInTheDocument();
    expect(screen.getByText("2 shown")).toBeInTheDocument();

    fireEvent.change(kind, { target: { value: "stock" } });
    expect(queryRowLink("Metal Pet Tee")).toBeNull();
    expect(queryRowLink("Camp Coffee Tee")).toBeInTheDocument();
  });

  it("links a custom listing's open orders, saying how many need you", async () => {
    renderPage();
    const link = await screen.findByRole("button", { name: "4 orders · 2 need you" });
    expect(within(rowFor("Western Pet Portrait Tee")).getByText("2 need you")).toBeInTheDocument();
    // No open orders, no link.
    expect(within(rowFor("Metal Pet Tee")).queryByText(/orders/)).toBeNull();

    fireEvent.click(link);
    expect(
      await screen.findByText("orders page ?listing=Western+Pet+Portrait+Tee"),
    ).toBeInTheDocument();
  });
});
