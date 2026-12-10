import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import * as api from "../../api/workspaceSettings";
import type { WorkspaceSettings, SettingsOutcome } from "../../api/workspaceSettings";
import { SettingsPanel } from "./SettingsPanel";
import { serveSettings, THREE_PROVIDERS, WEIGHTS, workspaceSettings } from "../../test/settings";

const initial = (weights = WEIGHTS) => workspaceSettings({ providers: THREE_PROVIDERS, weights });
const saved = (changes: Partial<WorkspaceSettings> = {}): SettingsOutcome => ({
  kind: "saved",
  settings: { ...initial(), revision: "s2", ...changes },
});

beforeEach(() => {
  serveSettings(initial());
  vi.spyOn(api, "saveSettings").mockResolvedValue(saved());
});
afterEach(() => vi.restoreAllMocks());

it("loads defaults without writing and saves a slider only once on completion", async () => {
  render(<SettingsPanel />);
  const slider = await screen.findByRole("slider", { name: "Listings drafted at once" });
  expect(slider).toHaveAttribute("min", "1");
  expect(slider).toHaveAttribute("max", "8");
  fireEvent.change(slider, { target: { value: "3" } });
  expect(api.saveSettings).not.toHaveBeenCalled();
  fireEvent.pointerUp(slider);
  fireEvent.blur(slider);
  await waitFor(() =>
    expect(api.saveSettings).toHaveBeenCalledExactlyOnceWith("s1", { concurrency: 3 }),
  );
  expect(await screen.findByText("Saved")).toBeInTheDocument();
});

it("normalizes relative weights for display only and resets just weights", async () => {
  vi.mocked(api.getSettings).mockResolvedValue(
    initial({
      reviews: 1,
      favourites_per_day: 1,
      search_rank: 1,
      views_per_day: 1,
      shop_sales: 1,
      shop_rating: 0,
    }),
  );
  render(<SettingsPanel />);
  const market = await screen.findByRole("region", { name: "Market SEO scoring" });
  expect(within(market).getByText("Not counted")).toBeInTheDocument();
  expect(within(market).getAllByText("20%", { selector: ".sp-legend__pct" })).toHaveLength(5);
  expect(api.saveSettings).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));
  await waitFor(() =>
    expect(api.saveSettings).toHaveBeenCalledExactlyOnceWith("s1", { weights: WEIGHTS }),
  );
  expect(screen.getByRole("button", { name: "Reset to defaults" })).toBeDisabled();
});

it("moves a divider by keyboard and saves once with only adjacent shares changed", async () => {
  render(<SettingsPanel />);
  const divider = await screen.findByRole("separator", {
    name: "Between Reviews and Favourites per day",
  });
  fireEvent.keyDown(divider, { key: "ArrowRight", shiftKey: true });
  fireEvent.keyUp(divider, { key: "ArrowRight", shiftKey: true });
  fireEvent.blur(divider);
  await waitFor(() =>
    expect(api.saveSettings).toHaveBeenCalledExactlyOnceWith("s1", {
      weights: { ...WEIGHTS, reviews: 35, favourites_per_day: 25 },
    }),
  );
  expect(divider).toHaveAttribute("aria-valuenow", "35");
});

it("drags adjacent shares, clamps at neighbors, and cancels an unfinished drag", async () => {
  render(<SettingsPanel />);
  const divider = await screen.findByRole("separator", {
    name: "Between Reviews and Favourites per day",
  });
  vi.spyOn(divider.parentElement as HTMLElement, "getBoundingClientRect").mockReturnValue({
    left: 0,
    width: 100,
  } as DOMRect);
  fireEvent.pointerDown(divider, { clientX: 30, pointerId: 1 });
  fireEvent.pointerMove(divider, { clientX: 90, pointerId: 1 });
  expect(divider).toHaveAttribute("aria-valuenow", "60");
  expect(api.saveSettings).not.toHaveBeenCalled();
  fireEvent.pointerUp(divider, { pointerId: 1 });
  fireEvent.lostPointerCapture(divider);
  await waitFor(() =>
    expect(api.saveSettings).toHaveBeenCalledExactlyOnceWith("s1", {
      weights: { ...WEIGHTS, reviews: 60, favourites_per_day: 0 },
    }),
  );
  fireEvent.pointerDown(divider, { clientX: 60, pointerId: 2 });
  fireEvent.pointerMove(divider, { clientX: 10, pointerId: 2 });
  fireEvent.pointerCancel(divider, { pointerId: 2 });
  expect(divider).toHaveAttribute("aria-valuenow", "60");
  expect(api.saveSettings).toHaveBeenCalledTimes(1);
});

it.each([
  [
    -10,
    {
      reviews: 20,
      favourites_per_day: 10,
      search_rank: 0,
      views_per_day: 60,
      shop_sales: 5,
      shop_rating: 5,
    },
  ],
  [
    10,
    {
      reviews: 30,
      favourites_per_day: 0,
      search_rank: 10,
      views_per_day: 50,
      shop_sales: 5,
      shop_rating: 5,
    },
  ],
])("restores stacked zero shares in pointer direction %s", async (direction, expected) => {
  vi.mocked(api.getSettings).mockResolvedValue(
    initial({ ...WEIGHTS, favourites_per_day: 0, search_rank: 0, views_per_day: 60 }),
  );
  render(<SettingsPanel />);
  const dividers = await screen.findAllByRole("separator");
  expect(dividers).toHaveLength(5);
  expect(dividers.every((divider) => divider.tabIndex === 0)).toBe(true);
  const divider = screen.getByRole("separator", {
    name: "Between Favourites per day and Search rank",
  });
  vi.spyOn(divider.parentElement as HTMLElement, "getBoundingClientRect").mockReturnValue({
    left: 0,
    width: 100,
  } as DOMRect);
  fireEvent.pointerDown(divider, { clientX: 30, pointerId: 1 });
  fireEvent.pointerMove(divider, { clientX: 31, pointerId: 1 });
  expect(api.saveSettings).not.toHaveBeenCalled();
  fireEvent.pointerMove(divider, { clientX: 30 + direction, pointerId: 1 });
  fireEvent.pointerUp(divider, { pointerId: 1 });
  await waitFor(() =>
    expect(api.saveSettings).toHaveBeenCalledExactlyOnceWith("s1", { weights: expected }),
  );
});

it("stops queued saves after conflict until explicit reload discards stale edits", async () => {
  vi.mocked(api.saveSettings).mockResolvedValue({ kind: "stale", message: "external edit" });
  render(<SettingsPanel />);
  const slider = await screen.findByRole("slider", { name: "Listings drafted at once" });
  fireEvent.change(slider, { target: { value: "2" } });
  fireEvent.keyUp(slider);
  fireEvent.change(slider, { target: { value: "4" } });
  fireEvent.keyUp(slider);
  expect(await screen.findByText(/Settings changed on disk/)).toBeInTheDocument();
  expect(slider).toBeDisabled();
  expect(screen.getAllByRole("separator").every((divider) => divider.tabIndex === -1)).toBe(true);
  expect(api.saveSettings).toHaveBeenCalledTimes(1);
  vi.mocked(api.getSettings).mockResolvedValue({
    ...initial(),
    revision: "external",
    concurrency: 3,
  });
  fireEvent.click(screen.getByRole("button", { name: "Reload settings" }));
  await waitFor(() =>
    expect(screen.getByRole("slider", { name: "Listings drafted at once" })).toHaveValue("3"),
  );
  expect(screen.getByRole("slider", { name: "Listings drafted at once" })).toBeEnabled();
  expect(api.saveSettings).toHaveBeenCalledTimes(1);
});

it("keeps invalid file errors visible through failed rechecks, without default controls", async () => {
  vi.mocked(api.getSettings).mockRejectedValue(
    new Error("settings.yaml: batch_ai.concurrency must be at least 1"),
  );
  render(<SettingsPanel />);
  expect(await screen.findByRole("alert")).toHaveTextContent("settings.yaml: batch_ai.concurrency");
  expect(screen.getByRole("heading", { name: "Settings could not be loaded" })).toBeVisible();
  expect(screen.queryByRole("slider")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Check file again" }));
  await waitFor(() => expect(api.getSettings).toHaveBeenCalledTimes(2));
  expect(screen.getByRole("alert")).toHaveTextContent("settings.yaml");
});

it("shows the controls once a recheck reads the corrected file", async () => {
  vi.mocked(api.getSettings)
    .mockRejectedValueOnce(new Error("settings.yaml: batch_ai.concurrency must be at least 1"))
    .mockResolvedValueOnce({ ...initial(), concurrency: 2 });
  render(<SettingsPanel />);
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Check file again" }));
  expect(await screen.findByRole("slider", { name: "Listings drafted at once" })).toHaveValue("2");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(api.saveSettings).not.toHaveBeenCalled();
});

it("retains refused field edits, keeps other controls usable, and retries network failures", async () => {
  vi.mocked(api.saveSettings).mockResolvedValueOnce({
    kind: "refused",
    message: "bad concurrency",
    fieldErrors: { concurrency: "Choose 1–8" },
  });
  render(<SettingsPanel />);
  const slider = await screen.findByRole("slider", { name: "Listings drafted at once" });
  fireEvent.change(slider, { target: { value: "3" } });
  fireEvent.blur(slider);
  const alerts = await screen.findAllByRole("alert");
  expect(alerts.map((alert) => alert.textContent)).toContainEqual(
    expect.stringContaining("Choose 1–8"),
  );
  expect(slider).toHaveValue("3");
  expect(
    screen.getByRole("separator", { name: "Between Reviews and Favourites per day" }),
  ).toHaveAttribute("tabindex", "0");
  vi.mocked(api.saveSettings).mockRejectedValueOnce(new Error("network down"));
  fireEvent.click(screen.getByRole("button", { name: "Retry save" }));
  expect(await screen.findByText("network down")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry save" }));
  expect(await screen.findByText("Saved")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
