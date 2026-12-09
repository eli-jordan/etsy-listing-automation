import { act, render, screen } from "@testing-library/react";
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
  it("says so on a buyer simulator's server, once the config arrives", async () => {
    serveConfig(false);
    await loadAppConfig();
    render(<SimulatorBanner />);
    expect(screen.queryByRole("note")).toBeNull();

    serveConfig(true);
    await act(() => loadAppConfig());

    expect(screen.getByRole("note")).toHaveTextContent("Buyer simulator.");
    expect(screen.getByRole("link", { name: "Fake Etsy inbox" })).toHaveAttribute(
      "href",
      "/messages",
    );
  });
});
