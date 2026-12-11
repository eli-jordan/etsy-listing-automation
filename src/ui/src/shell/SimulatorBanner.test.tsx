import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { loadAppConfig } from "../api/appConfig";
import { fakeApi } from "../test/api";
import { SimulatorBanner } from "./SimulatorBanner";

function serveConfig(simulator: boolean) {
  fakeApi().on("GET", "/api/app-config", () => ({
    etsy_url: simulator ? "http://localhost:8100" : "https://www.etsy.com",
    simulator,
  }));
}

describe("SimulatorBanner", () => {
  it("shows a bubble on a buyer simulator's server whose flyout says so", async () => {
    serveConfig(false);
    await loadAppConfig();
    render(<SimulatorBanner />);
    expect(screen.queryByRole("button", { name: "Buyer simulator" })).toBeNull();

    serveConfig(true);
    await act(() => loadAppConfig());
    expect(screen.queryByRole("note")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Buyer simulator" }));
    expect(screen.getByRole("note")).toHaveTextContent("Buyer simulator.");
    expect(screen.getByRole("link", { name: "Fake Etsy inbox" })).toHaveAttribute(
      "href",
      "/messages",
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("note")).toBeNull();
  });
});
