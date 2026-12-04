import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadAppConfig } from "../api/appConfig";
import { api } from "../api/client";
import { SimulatorBanner } from "./SimulatorBanner";

function config(simulator: boolean) {
  const data = {
    etsy_url: simulator ? "http://localhost:8100" : "https://www.etsy.com",
    simulator,
  };
  return { data, error: undefined, response: new Response(null, { status: 200 }) } as never;
}

describe("SimulatorBanner", () => {
  afterEach(() => vi.restoreAllMocks());

  it("says so on a buyer simulator's server, once the config arrives", async () => {
    vi.spyOn(api, "GET").mockResolvedValueOnce(config(false));
    await loadAppConfig();
    render(<SimulatorBanner />);
    expect(screen.queryByRole("note")).toBeNull();

    vi.spyOn(api, "GET").mockResolvedValueOnce(config(true));
    await act(() => loadAppConfig());

    expect(screen.getByRole("note")).toHaveTextContent("Buyer simulator.");
    expect(screen.getByRole("link", { name: "Fake Etsy inbox" })).toHaveAttribute(
      "href",
      "/messages",
    );
  });
});
