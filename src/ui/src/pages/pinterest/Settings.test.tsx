import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { components } from "../../api/schema";
import { refusal } from "../../test/api";
import { serveYear, settings } from "../../test/pinterestYear";
import { renderAt } from "../../test/router";
import { PinterestPage } from "./PinterestPage";

type Settings = components["schemas"]["PinterestSettingsResponse"];
type Changes = components["schemas"]["PinterestSettingsChanges"];

/** The fake server answering each settings save with `start` changed as the PATCH says,
 * under the next revision. */
function serveSettings(start: Settings = settings()) {
  let current = start;
  let n = 1;
  const server = serveYear().on("GET", "/api/pinterest/settings", () => current);
  server.on("PATCH", "/api/pinterest/settings", ({ body }) => {
    const changes = body as Changes;
    n += 1;
    current = {
      ...current,
      revision: `s${n}`,
      schedule: { ...current.schedule, ...changes.schedule },
      balance: { ...current.balance, ...changes.balance },
      mix: { ...current.mix, ...changes.mix },
      scenes: { ...current.scenes, ...changes.scenes },
    };
    // As the server does: the scenes left follow the saved budget.
    const { used } = current.scene_use;
    const held = start.scenes.monthly_budget - start.scene_use.used - start.scene_use.left;
    current.scene_use = {
      ...current.scene_use,
      left: Math.max(0, current.scenes.monthly_budget - used - held),
    };
    return current;
  });
  return server;
}

const saves = (server: ReturnType<typeof serveSettings>) =>
  server.taken.filter((t) => t.method === "PATCH");

function renderSettings() {
  return renderAt("/pinterest/settings", { "/pinterest/settings": <PinterestPage /> });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 21, 10));
});
afterEach(() => vi.useRealTimers());

describe("Settings: Schedule", () => {
  it("steps pins per week, saving each step with the revision it read", async () => {
    const server = serveSettings();
    renderSettings();

    const steps = await screen.findByRole("group", { name: "pins per week" });
    expect(screen.getByText("Every day")).toBeInTheDocument();
    fireEvent.click(within(steps).getByRole("button", { name: "More pins per week" }));
    fireEvent.click(within(steps).getByRole("button", { name: "More pins per week" }));

    await waitFor(() => expect(saves(server)).toHaveLength(2));
    expect(saves(server).map((t) => t.body)).toEqual([
      { schedule: { pins_per_week: 8 } },
      { schedule: { pins_per_week: 9 } },
    ]);
    expect(saves(server).map((t) => t.headers.get("if-match"))).toEqual(["s1", "s2"]);
    expect(within(steps).getByText("9")).toBeInTheDocument();
    expect(screen.getByText("Every day, two on Mon and Thu")).toBeInTheDocument();
  });

  it("stops the steppers at their ends", async () => {
    const start = settings();
    serveSettings({ ...start, schedule: { ...start.schedule, pins_per_week: 14 } });
    renderSettings();

    const steps = await screen.findByRole("group", { name: "pins per week" });
    expect(within(steps).getByRole("button", { name: "More pins per week" })).toBeDisabled();
    expect(within(steps).getByRole("button", { name: "Fewer pins per week" })).toBeEnabled();
  });

  it("names the days three pins a week post on", async () => {
    const start = settings();
    serveSettings({ ...start, schedule: { ...start.schedule, pins_per_week: 3 } });
    renderSettings();

    expect(await screen.findByText("Mon, Wed and Fri")).toBeInTheDocument();
  });

  it("drops a posting day, and keeps the last one", async () => {
    const start = settings();
    const server = serveSettings({
      ...start,
      schedule: { ...start.schedule, days: ["mon", "tue"] },
    });
    renderSettings();

    const days = await screen.findByRole("group", { name: "Posting days" });
    fireEvent.click(within(days).getByRole("button", { name: /^Mon/ }));
    await waitFor(() => expect(saves(server)).toHaveLength(1));
    expect(saves(server)[0]?.body).toEqual({ schedule: { days: ["tue"] } });
    expect(within(days).getByRole("button", { name: /^Tue/ })).toBeDisabled();
    fireEvent.click(within(days).getByRole("button", { name: /^Sat/ }));
    await waitFor(() => expect(saves(server)).toHaveLength(2));
    expect(saves(server)[1]?.body).toEqual({ schedule: { days: ["tue", "sat"] } });
  });

  it("saves when next week is prepared", async () => {
    const server = serveSettings();
    renderSettings();

    fireEvent.change(await screen.findByRole("combobox", { name: /Prepare next week/ }), {
      target: { value: "fri-18:00" },
    });
    await waitFor(() => expect(saves(server)).toHaveLength(1));
    expect(saves(server)[0]?.body).toEqual({ schedule: { prepare: "fri-18:00" } });
  });

  it("moves the second pin off noon when Post at becomes noon, in the same save", async () => {
    const server = serveSettings();
    renderSettings();

    const postAt = await screen.findByRole("combobox", { name: /Post at/ });
    fireEvent.change(postAt, { target: { value: "12:00" } });
    await waitFor(() => expect(saves(server)).toHaveLength(1));
    expect(saves(server)[0]?.body).toEqual({
      schedule: { post_at: "12:00", second_pin_at: "20:00" },
    });

    fireEvent.change(postAt, { target: { value: "09:00" } });
    await waitFor(() => expect(saves(server)).toHaveLength(2));
    expect(saves(server)[1]?.body).toEqual({
      schedule: { post_at: "09:00", second_pin_at: "20:00" },
    });
  });

  it("shows a refused save as an alert and reads the settings again", async () => {
    const server = serveSettings();
    server.on("PATCH", "/api/pinterest/settings", () =>
      refusal(412, "pinterest.yaml changed since it was read"),
    );
    renderSettings();

    const steps = await screen.findByRole("group", { name: "pins per week" });
    fireEvent.click(within(steps).getByRole("button", { name: "More pins per week" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("pinterest.yaml changed");
    await waitFor(() => expect(within(steps).getByText("7")).toBeInTheDocument());
  });
});

describe("Settings: Adjusted from clicks", () => {
  const whatToPin = () => screen.findByRole("group", { name: "What to pin" });

  it("locks the split while auto-adjust is on and says what it waits for", async () => {
    serveSettings();
    renderSettings();

    const card = await whatToPin();
    expect(within(card).getByRole("switch", { name: /Auto-adjust from clicks/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(card).queryByRole("separator")).not.toBeInTheDocument();
    expect(within(card).getByTitle("Seasonal: 60%")).toBeInTheDocument();
    expect(within(card).getByText(/20 outbound clicks over the last 8 weeks/)).toBeInTheDocument();
  });

  it("names each share in a legend under the bar, for a phone too narrow for the labels", async () => {
    serveSettings();
    renderSettings();

    const legend = within(await whatToPin()).getByRole("list", { name: "What to pin shares" });
    expect(
      within(legend)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Seasonal 60%", "New 20%", "Best sellers 20%"]);
  });

  it("turns auto-adjust off, then moves a divider keeping the shares at 100", async () => {
    const server = serveSettings();
    renderSettings();

    const card = await whatToPin();
    fireEvent.click(within(card).getByRole("switch", { name: /Auto-adjust from clicks/ }));
    await waitFor(() => expect(saves(server)).toHaveLength(1));
    expect(saves(server)[0]?.body).toEqual({ balance: { auto: false } });

    const divider = await within(card).findByRole("separator", {
      name: "Between Seasonal and New",
    });
    fireEvent.keyDown(divider, { key: "ArrowLeft", shiftKey: true });
    await waitFor(() => expect(saves(server)).toHaveLength(2));
    expect(saves(server)[1]?.body).toEqual({
      balance: { shares: { seasonal: 55, new: 25, best: 20 } },
    });
    expect(within(card).getByTitle("New: 25%")).toBeInTheDocument();
  });

  it("offers pin type steppers once auto-adjust is off", async () => {
    const start = settings();
    const server = serveSettings({ ...start, mix: { ...start.mix, auto: false } });
    renderSettings();

    const card = await screen.findByRole("group", { name: "Pin types" });
    expect(within(card).getByText("4")).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "More AI scenes a week" }));
    await waitFor(() => expect(saves(server)).toHaveLength(1));
    expect(saves(server)[0]?.body).toEqual({ mix: { scenes_per_week: 3 } });
    fireEvent.click(within(card).getByRole("button", { name: "Fewer videos a week" }));
    await waitFor(() => expect(saves(server)).toHaveLength(2));
    expect(saves(server)[1]?.body).toEqual({ mix: { videos_per_week: 0 } });
  });

  it("hides the pin type steppers while auto-adjust is on", async () => {
    serveSettings();
    renderSettings();

    const card = await screen.findByRole("group", { name: "Pin types" });
    expect(
      within(card).queryByRole("button", { name: /AI scenes a week/ }),
    ).not.toBeInTheDocument();
  });
});

describe("Settings: auto-adjust's values", () => {
  const automatic = {
    at: "2026-12-28T14:00:00Z",
    shares: { seasonal: 55, new: 25, best: 20 },
    balance_reason: "Seasonal pins earned 2.6× the clicks of new listings in 8 weeks",
    scenes_per_week: 1,
    videos_per_week: 2,
    mix_reason: "Videos earned 2× the clicks of AI scenes in 8 weeks",
  };

  it("shows the automatic split, mix and why while auto-adjust is on", async () => {
    serveSettings(settings({ automatic }));
    renderSettings();

    const balance = await screen.findByRole("group", { name: "What to pin" });
    expect(within(balance).getByTitle("Seasonal: 55%")).toBeInTheDocument();
    expect(within(balance).getByText(/Seasonal pins earned 2.6×/)).toBeInTheDocument();
    const types = screen.getByRole("group", { name: "Pin types" });
    expect(within(types).getByText("4")).toBeInTheDocument();
    expect(within(types).getByText("2")).toBeInTheDocument();
    expect(within(types).getByText(/Videos earned 2×/)).toBeInTheDocument();
  });

  it("shows the hand-set values once auto-adjust is off", async () => {
    const start = settings({ automatic });
    serveSettings({ ...start, balance: { ...start.balance, auto: false } });
    renderSettings();

    const balance = await screen.findByRole("group", { name: "What to pin" });
    expect(within(balance).getByTitle("Seasonal: 60%")).toBeInTheDocument();
    expect(within(balance).queryByText(/Seasonal pins earned/)).not.toBeInTheDocument();
  });
});

describe("Settings: AI scenes", () => {
  it("counts a remake on its way among the scenes no longer left", async () => {
    const used = { month: "2026-12", used: 1, left: 0, renews: "2027-01-01" };
    serveSettings({ ...settings(), scenes: { monthly_budget: 2 }, scene_use: used });
    renderSettings();

    expect(await screen.findByText(/^1 used in December, 0 left\./)).toBeInTheDocument();
  });

  it("steps the monthly budget and meters the scenes used", async () => {
    const used = { month: "2026-12", used: 4, left: 11, renews: "2027-01-01" };
    const server = serveSettings({ ...settings(), scene_use: used });
    renderSettings();

    const meter = await screen.findByRole("meter", { name: "AI scenes used" });
    expect(meter).toHaveAttribute("aria-valuenow", "4");
    expect(meter).toHaveAttribute("aria-valuemax", "15");
    expect(
      screen.getByText(
        "4 used in December, 11 left. Model shots and flat lays, new or changed, each use one. Resets January 1.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "More AI scenes a month" }));
    await waitFor(() => expect(saves(server)).toHaveLength(1));
    expect(saves(server)[0]?.body).toEqual({ scenes: { monthly_budget: 16 } });
    expect(await screen.findByText(/^4 used in December, 12 left\./)).toBeInTheDocument();
  });
});
