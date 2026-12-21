import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { components } from "../../api/schema";
import { serveYear } from "../../test/pinterestYear";
import { renderAt } from "../../test/router";
import { PinterestPage } from "./PinterestPage";

type Stats = components["schemas"]["PinStatsView"];

function stats(over: Partial<Stats> = {}): Stats {
  return {
    read: true,
    pins: 91,
    impressions: 34854,
    outbound_clicks: 222,
    saves: 599,
    weeks: [
      { start: "2026-11-30", app_made: 2, scenes: 0, videos: 0 },
      { start: "2026-12-07", app_made: 3, scenes: 1, videos: 4 },
      { start: "2026-12-14", app_made: 6, scenes: 1, videos: 5 },
    ],
    top: [
      {
        id: "2026-11-30-2",
        week_id: "2026-11-30",
        title: "Starry New Year slideshow",
        pattern: "video",
        clicks: 14,
        image_url: "/api/pinterest/pins/2026-11-30-2/cover?v=1",
      },
      {
        id: "2026-11-30-1",
        week_id: "2026-11-30",
        title: "The Midnight Kiss: Klimt NYE Shirt",
        pattern: "mockup",
        clicks: 11,
        image_url: null,
      },
    ],
    ...over,
  };
}

function serveStats(answer: Stats = stats()) {
  return serveYear().on("GET", "/api/pinterest/stats", () => answer);
}

const asked = (server: ReturnType<typeof serveStats>) =>
  server.taken
    .filter((t) => t.path === "/api/pinterest/stats")
    .map((t) => [t.query.get("from"), t.query.get("to")]);

function renderStats() {
  return renderAt("/pinterest/stats", { "/pinterest/stats": <PinterestPage /> });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // Monday Dec 21: the last whole week ended yesterday, Sunday Dec 20.
  vi.setSystemTime(new Date(2026, 11, 21, 10));
});
afterEach(() => vi.useRealTimers());

describe("Pin stats", () => {
  it("asks for the last 3 months of whole weeks and shows the tiles in order", async () => {
    const server = serveStats();
    renderStats();

    const tiles = await screen.findByRole("list", { name: "Totals" });
    expect(
      within(tiles)
        .getAllByRole("listitem")
        .map((t) => t.textContent),
    ).toEqual(["91pins posted", "34,854impressions", "222outbound clicks", "599saves"]);
    expect(asked(server)).toEqual([["2026-09-21", "2026-12-20"]]);
    expect(
      screen.getByRole("button", { name: "Time range: 21 Sep – 20 Dec 2026" }),
    ).toBeInTheDocument();
  });

  it("changes the range from the dropdown, and offers custom dates", async () => {
    const server = serveStats();
    renderStats();

    fireEvent.click(await screen.findByRole("button", { name: /Time range/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Last week" }));
    await waitFor(() => expect(asked(server)).toContainEqual(["2026-12-14", "2026-12-20"]));
    expect(screen.getByRole("button", { name: /Time range/ })).toHaveTextContent(
      "Last week · 14 Dec – 20 Dec 2026",
    );

    fireEvent.click(screen.getByRole("button", { name: /Time range/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Last year" }));
    await waitFor(() => expect(asked(server)).toContainEqual(["2025-12-22", "2026-12-20"]));

    fireEvent.click(screen.getByRole("button", { name: /Time range/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Custom dates…" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-11-02" } });
    await waitFor(() => expect(asked(server)).toContainEqual(["2026-11-02", "2026-12-20"]));
  });

  it("draws a bar a week, a bar a month for Last year, and says it is weekly only", async () => {
    serveStats();
    renderStats();

    const chart = await screen.findByRole("figure", { name: /one bar a week/ });
    expect(within(chart).getAllByTitle(/clicks$/)).toHaveLength(3);
    expect(within(chart).getByTitle("Dec 14: 12 clicks")).toBeInTheDocument();
    expect(screen.getByText("Weekly until Pinterest's API is connected.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Time range/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Last year" }));
    const yearly = await screen.findByRole("figure", { name: /one bar a month/ });
    expect(within(yearly).getByTitle("Dec: 20 clicks")).toBeInTheDocument();
  });

  it("insets the top pins with their clicks over the chart", async () => {
    serveStats();
    renderStats();

    const inset = await screen.findByRole("complementary", { name: "Clicks per pin" });
    const rows = within(inset).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Starry New Year slideshow14",
      "The Midnight Kiss: Klimt NYE Shirt11",
    ]);
    expect(within(rows[0] as HTMLElement).getByRole("img")).toHaveAttribute(
      "src",
      "/api/pinterest/pins/2026-11-30-2/cover?v=1",
    );
  });

  it("says stats arrive after the first read-back", async () => {
    serveStats(stats({ read: false, weeks: [], top: [] }));
    renderStats();

    expect(
      await screen.findByText("Stats arrive after Monday's first read-back."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Totals" })).not.toBeInTheDocument();
  });
});
