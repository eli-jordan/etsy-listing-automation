import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { fakeApi } from "../test/api";
import { installPush } from "../test/push";
import type { ListingSummary } from "../types";
import { DashboardPage } from "./DashboardPage";

function summary(over: Partial<ListingSummary> & { name: string }): ListingSummary {
  return {
    garment_profile: "comfort-colors-1717",
    design: "take-a-hike",
    colour_count: 2,
    kind: "stock",
    status: "draft",
    issue_counts: { block: 0, warn: 0 },
    etsy_listing_id: null,
    printify_product_id: null,
    gestures: [],
    ...over,
  };
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/listings/new" element={<p>new-listing page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

function card(label: string): HTMLElement {
  const el = screen.getByText(label).closest(".stat-card");
  if (el === null) throw new Error(`no stat card for ${label}`);
  return el as HTMLElement;
}

describe("DashboardPage", () => {
  it("counts each lifecycle state separately", async () => {
    fakeApi().on("GET", "/api/listings", () => [
      summary({ name: "a", status: "live" }),
      summary({ name: "b", status: "live" }),
      summary({ name: "c", status: "draft" }),
      summary({ name: "d", status: "deployed" }),
      summary({ name: "e", status: "dirty" }),
    ]);
    renderPage();

    await waitFor(() => expect(within(card("Live")).getByText("2")).toBeInTheDocument());
    expect(within(card("Draft")).getByText("1")).toBeInTheDocument();
    expect(within(card("Deployed")).getByText("1")).toBeInTheDocument();
    expect(within(card("Dirty")).getByText("1")).toBeInTheDocument();
  });

  it("shows zeroes rather than nothing on an empty workspace", async () => {
    fakeApi().on("GET", "/api/listings", () => []);
    renderPage();

    await waitFor(() => expect(within(card("Live")).getByText("0")).toBeInTheDocument());
  });

  it("starts a new listing from here too", async () => {
    fakeApi().on("GET", "/api/listings", () => []);
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "+ New listing" }));
    await waitFor(() => expect(screen.getByText("new-listing page")).toBeInTheDocument());
  });

  it("reports a failed load rather than showing counts of nothing", async () => {
    fakeApi().on("GET", "/api/listings", () => new Response(null, { status: 500 }));
    renderPage();

    await waitFor(() => expect(screen.getByText("failed to load listings")).toBeInTheDocument());
    expect(screen.queryByText("Published")).not.toBeInTheDocument();
  });
});

describe("the intake alert", () => {
  it("shows on the Dashboard while order syncs keep failing", async () => {
    const alert = "The last 4 order syncs with Etsy failed, so new orders may be missing: 503";
    fakeApi()
      .on("GET", "/api/listings", () => [])
      .on("GET", "/api/orders", () => ({
        orders: [],
        needs_you: 0,
        synced_at: null,
        extension_alert: null,
        intake_alert: alert,
      }));

    renderPage();

    expect(await screen.findByText(alert)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sync now" })).toBeInTheDocument();
  });
});

describe("the one-time notifications card", () => {
  it("asks to turn on notifications above the counts in the Home Screen app", async () => {
    const push = installPush();
    fakeApi()
      .on("GET", "/api/push", () => ({ public_key: "BKey", devices: [] }))
      .on("GET", "/api/listings", () => []);
    try {
      renderPage();
      const card = await screen.findByRole("region", { name: "Notifications" });
      await waitFor(() => expect(card.nextElementSibling).not.toBeNull());
      const counts = card.parentElement?.querySelector(".stat-row");
      expect(counts).not.toBeNull();
      expect(card.compareDocumentPosition(counts as Element)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    } finally {
      push.uninstall();
    }
  });
});
