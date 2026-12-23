import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { CHECKED_EVENT } from "./events";
import { Simulator } from "./Simulator";

beforeEach(() => {
  vi.spyOn(api, "getOverview").mockResolvedValue({
    workspace: "/sim",
    copied_from: null,
    copied_at: null,
    conversations: [],
  });
});
afterEach(() => vi.restoreAllMocks());

const hear = (detail: { text: string; error?: boolean }) =>
  act(() => {
    window.dispatchEvent(new CustomEvent(CHECKED_EVENT, { detail }));
  });

describe("the simulator's toast", () => {
  it("raises an error as an alert, as Etsy's own pages do", () => {
    render(<Simulator />);
    hear({ text: "That date isn't allowed", error: true });
    expect(screen.getByRole("alert")).toHaveTextContent("That date isn't allowed");
  });

  it("gives other news as a status", () => {
    render(<Simulator />);
    hear({ text: "Checked" });
    expect(screen.getByRole("status")).toHaveTextContent("Checked");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
