import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderAt } from "../../test/router";
import { pinWeek, runningWeek, serveWeek, sevenPins } from "../../test/pinterest";
import { PinterestDashboardCard } from "./DashboardCard";

function renderCard() {
  return renderAt("/", { "/": <PinterestDashboardCard />, "/pinterest": <p>the week</p> });
}

describe("PinterestDashboardCard", () => {
  it("says next week's pins are ready with how many wait, and opens the week", async () => {
    const pins = sevenPins().map((p) =>
      p.id === "p1" ? { ...p, status: "approved" as const } : p,
    );
    serveWeek(pinWeek(pins));
    const { router } = renderCard();

    const card = await screen.findByRole("link", {
      name: /Next week's pins are ready · 6 to review/,
    });
    card.click();
    await waitFor(() => expect(router.state.location.pathname).toBe("/pinterest"));
  });

  it("counts next week's pins while this week's still post", async () => {
    serveWeek([runningWeek(), pinWeek(sevenPins())]);
    renderCard();

    expect(await screen.findByRole("link", { name: /7 to review/ })).toBeInTheDocument();
  });

  it("shows nothing while the week is running, building or missing", async () => {
    const server = serveWeek(pinWeek(sevenPins(), { status: "running" }));
    renderCard();
    await waitFor(() => expect(server.sent("GET", "/api/pinterest/weeks")).toHaveLength(1));
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows nothing once every pin is decided", async () => {
    const pins = sevenPins().map((p) => ({ ...p, status: "approved" as const }));
    const server = serveWeek(pinWeek(pins));
    renderCard();
    await waitFor(() => expect(server.sent("GET", "/api/pinterest/weeks")).toHaveLength(1));
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
