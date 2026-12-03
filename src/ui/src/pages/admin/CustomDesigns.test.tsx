import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from "vitest";
import * as balancesApi from "../../api/providerBalances";
import type { ProviderBalances } from "../../api/providerBalances";
import * as t3Api from "../../api/t3Project";
import type { T3ProjectStatus } from "../../api/t3Project";
import * as api from "../../api/workspaceSettings";
import type { SettingsOutcome, WorkspaceSettings } from "../../api/workspaceSettings";
import { CUSTOM_DESIGNS, CUSTOM_DESIGNS_FIELDS } from "../../test/customDesigns";
import { SettingsPanel } from "./SettingsPanel";

// Admin → Settings → Custom designs: Orders (the policy beside the order's timeline) and
// Design agent (the T3 project, the image providers with the balances the last run saw, and
// each run's limits). Each field saves on leaving it.

const WEIGHTS = {
  reviews: 30,
  favourites_per_day: 30,
  search_rank: 20,
  views_per_day: 10,
  shop_sales: 5,
  shop_rating: 5,
};
const settings = (changes: Partial<WorkspaceSettings> = {}): WorkspaceSettings => ({
  revision: "s1",
  template_positions: { scale: { min: 0.8, max: 1.1 }, offset: 0.1, rotation: 15 },
  concurrency: 1,
  providers: [{ name: "codex", enabled: true }],
  weights: WEIGHTS,
  default_weights: WEIGHTS,
  step_limit_minutes: 5,
  run_limit_minutes: 20,
  ...CUSTOM_DESIGNS_FIELDS,
  ...changes,
});

const NOW = Date.parse("2026-12-03T12:00:00Z");
const READY: T3ProjectStatus = { root: "C:/shop", title: "TakeAHikeTees", ready: true, gaps: [] };
const NO_T3 = { key: "command:t3", message: "The app can't find t3.", fixable: false };
const NOT_SET_UP: T3ProjectStatus = {
  ...READY,
  ready: false,
  gaps: [
    { key: "project", message: "No T3 Code project for this workspace yet.", fixable: true },
    NO_T3,
  ],
};
const UNSEEN: ProviderBalances = { kie_key_set: true };
/** 126 credits over 18 days is 7 a day: under the 10 kept, so Kie goes first. */
const KITTL_LOW: ProviderBalances = {
  seen_at: "2026-12-03T10:00:00Z",
  kittl: { remaining: 126, expires: "2026-12-21T09:00:00Z" },
  kie_credits: 1840,
  kie_key_set: true,
};

let save: MockInstance<typeof api.saveSettings>;
beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  vi.spyOn(api, "getModelCatalogs").mockResolvedValue({ cache_seconds: 1800, providers: {} });
  save = vi
    .spyOn(api, "saveSettings")
    .mockResolvedValue({ kind: "saved", settings: settings({ revision: "s2" }) });
  vi.spyOn(t3Api, "getT3ProjectStatus").mockResolvedValue(READY);
  vi.spyOn(balancesApi, "getProviderBalances").mockResolvedValue(UNSEEN);
});
afterEach(() => vi.restoreAllMocks());

async function open(loaded = settings()) {
  vi.spyOn(api, "getSettings").mockResolvedValue(loaded);
  render(<SettingsPanel section="custom" />);
  return screen.findByRole("region", { name: "Custom designs" });
}

async function openAgent(loaded = settings()) {
  const panel = await open(loaded);
  fireEvent.click(within(panel).getByRole("tab", { name: /Design agent/ }));
  return within(panel).getByRole("tabpanel", { name: /Design agent/ });
}

const field = (scope: HTMLElement, name: string) => within(scope).getByRole("textbox", { name });

function edit(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

it("opens on Orders with the saved policy and says buyer messages are on each listing", async () => {
  const panel = await open();

  expect(panel).toHaveTextContent("Buyer messages are set on each custom listing.");
  expect(within(panel).getByRole("tab", { name: "Orders" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const orders = within(panel).getByRole("tabpanel", { name: "Orders" });
  expect(field(orders, "Reply within, hours")).toHaveValue("24");
  expect(field(orders, "Print anyway after, hours")).toHaveValue("48");
  expect(field(orders, "Free revisions")).toHaveValue("2");
  expect(field(orders, "Extra revision price, US dollars")).toHaveValue("5.50");
  expect(orders).toHaveTextContent("3 to 7 business days");
  expect(within(panel).queryByRole("region", { name: "Buyer messages" })).toBeNull();
});

it("redraws the order's timeline and revisions from the fields as they are typed", async () => {
  const panel = await open();
  const orders = within(panel).getByRole("tabpanel", { name: "Orders" });

  fireEvent.change(field(orders, "Reply within, hours"), { target: { value: "30" } });
  fireEvent.change(field(orders, "Print anyway after, hours"), { target: { value: "60" } });
  fireEvent.change(field(orders, "Free revisions"), { target: { value: "3" } });
  fireEvent.change(field(orders, "Extra revision price, US dollars"), { target: { value: "" } });

  expect(within(orders).getByText("After 30 hours, no reply")).toBeTruthy();
  expect(within(orders).getByText("After 60 hours, still no reply")).toBeTruthy();
  expect(within(orders).getByText("Revision 4")).toBeTruthy();
  expect(within(orders).getByText("a small fee each, by Etsy custom order")).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});

it("saves a changed value when the field is left, and only that value", async () => {
  const panel = await open();

  edit(field(panel, "Reply within, hours"), "12");

  await waitFor(() =>
    expect(save).toHaveBeenCalledWith("s1", { custom_designs: { reply_within_hours: 12 } }),
  );
});

it("saves the extra revision price in US dollars, and empty as none", async () => {
  const panel = await open();
  const price = field(panel, "Extra revision price, US dollars");

  edit(price, "7.25");
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith("s1", { custom_designs: { extra_revision_price: 7.25 } }),
  );
  edit(price, "");
  await waitFor(() =>
    expect(save).toHaveBeenLastCalledWith("s2", {
      custom_designs: { extra_revision_price: null },
    }),
  );
});

it("shows a cleared extra revision price as empty", async () => {
  const panel = await open(
    settings({ custom_designs: { ...CUSTOM_DESIGNS, extra_revision_price: null } }),
  );

  expect(field(panel, "Extra revision price, US dollars")).toHaveValue("");
  expect(panel).toHaveTextContent("a small fee each");
});

it("leaving a field unchanged saves nothing", async () => {
  const panel = await open();

  edit(field(panel, "Free revisions"), "2");

  expect(save).not.toHaveBeenCalled();
});

it("refuses printing anyway before the stated reply time without saving", async () => {
  const panel = await open();
  const printAfter = field(panel, "Print anyway after, hours");

  edit(printAfter, "12");

  expect(within(panel).getByRole("alert")).toHaveTextContent(
    "At least the reply time (24 hours), so nothing prints before the buyer could reply.",
  );
  expect(printAfter).toHaveAttribute("aria-invalid", "true");
  expect(save).not.toHaveBeenCalled();
});

it("saves a longer reply time once the print-anyway time it waited on is saved too", async () => {
  const panel = await open();

  edit(field(panel, "Reply within, hours"), "60");
  expect(within(panel).getByRole("alert")).toHaveTextContent("At least the reply time (60 hours)");
  expect(save).not.toHaveBeenCalled();
  edit(field(panel, "Print anyway after, hours"), "72");

  await waitFor(() =>
    expect(save).toHaveBeenCalledWith("s1", {
      custom_designs: { reply_within_hours: 60, print_anyway_after_hours: 72 },
    }),
  );
});

it.each([
  ["Free revisions", "-1", "A whole number, 0 or more."],
  ["Extra revision price, US dollars", "0", "An amount more than 0, with at most two decimals."],
  [
    "Extra revision price, US dollars",
    "4.999",
    "An amount more than 0, with at most two decimals.",
  ],
])("refuses %s of %s", async (label, value, message) => {
  const panel = await open();

  edit(field(panel, label), value);

  expect(within(panel).getByRole("alert")).toHaveTextContent(message);
  expect(save).not.toHaveBeenCalled();
});

it.each([
  ["Runs at once", "0", "A whole number, 1 or more."],
  ["Images per run", "2.5", "A whole number, 1 or more."],
  ["Spend per run, US dollars", "-1", "An amount of 0 or more, with at most two decimals."],
])("refuses the design agent's %s of %s", async (label, value, message) => {
  const agent = await openAgent();

  edit(field(agent, label), value);

  expect(within(agent).getByRole("alert")).toHaveTextContent(message);
  expect(save).not.toHaveBeenCalled();
});

it("shows the spend per run in dollars and cents and saves it under the budget", async () => {
  const agent = await openAgent();
  const spend = field(agent, "Spend per run, US dollars");
  expect(spend).toHaveValue("0.60");

  edit(spend, "0.75");

  await waitFor(() =>
    expect(save).toHaveBeenCalledWith("s1", { custom_designs: { budget: { max_spend: "0.75" } } }),
  );
});

it("carries a change whose save failed in the next save, so it isn't lost", async () => {
  save.mockResolvedValueOnce({
    kind: "refused",
    message: "Not saved",
    fieldErrors: {},
  } satisfies SettingsOutcome);
  const agent = await openAgent();

  edit(field(agent, "Time limit, minutes"), "30");
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  edit(field(agent, "Runs at once"), "2");

  await waitFor(() =>
    expect(save).toHaveBeenLastCalledWith(expect.any(String), {
      custom_designs: { design_runs: { timeout_minutes: 30, max_concurrent: 2 } },
    }),
  );
});

it("saves the provider order when picked", async () => {
  const agent = await openAgent();

  fireEvent.click(within(agent).getByRole("radio", { name: "Kie, then Kittl" }));

  await waitFor(() =>
    expect(save).toHaveBeenCalledWith("s1", { custom_designs: { providers: ["kie", "kittl"] } }),
  );
  expect(within(agent).getByRole("radio", { name: "Kie, then Kittl" })).toBeChecked();
});

it("saves the Kittl reserve, where 0 turns it off, and refuses less", async () => {
  const agent = await openAgent();
  const reserve = field(agent, "Kittl credits kept a day");

  edit(reserve, "-1");
  expect(within(agent).getByRole("alert")).toHaveTextContent("A whole number, 0 or more.");
  expect(save).not.toHaveBeenCalled();

  edit(reserve, "0");
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith("s1", { custom_designs: { kittl_reserve_per_day: 0 } }),
  );
});

it("says the balances aren't seen before any design run", async () => {
  const agent = await openAgent();

  expect(within(agent).getByRole("group", { name: "Kittl" })).toHaveTextContent(
    "Credits not seen yet",
  );
  const kie = within(agent).getByRole("group", { name: "Kie" });
  expect(kie).toHaveTextContent("Connected");
  expect(kie).toHaveTextContent("credits not seen yet");
});

it("shows the balances the last run saw, and Kie first while Kittl is under the reserve", async () => {
  vi.mocked(balancesApi.getProviderBalances).mockResolvedValue(KITTL_LOW);
  const panel = await open();
  const agentTab = within(panel).getByRole("tab", { name: /Design agent/ });
  await waitFor(() =>
    expect(within(agentTab).getByRole("img")).toHaveAccessibleName(
      "Kittl is under the credits you keep",
    ),
  );
  fireEvent.click(agentTab);
  const agent = within(panel).getByRole("tabpanel", { name: /Design agent/ });

  const kittl = within(agent).getByRole("group", { name: "Kittl" });
  expect(kittl).toHaveTextContent("126 credits left, renews 21 Dec · 7 a day");
  expect(kittl).toHaveTextContent("Kittl seen in the last run, 2 hrs ago.");
  expect(kittl).toHaveTextContent("Kie goes first today");
  expect(within(agent).getByRole("group", { name: "Kie" })).toHaveTextContent("1,840 credits left");

  fireEvent.change(field(agent, "Kittl credits kept a day"), { target: { value: "5" } });

  expect(kittl).toHaveTextContent("Goes first");
  expect(within(agentTab).queryByRole("img")).toBeNull();
  fireEvent.click(within(agent).getByRole("radio", { name: "Kie only" }));
  expect(within(agent).queryByRole("group", { name: "Kittl" })).toBeNull();
});

it("says the T3 project is ready when nothing is missing", async () => {
  const agent = await openAgent();

  const t3 = within(agent).getByRole("region", { name: "T3 project" });
  expect(await within(t3).findByRole("status")).toHaveTextContent("Ready");
  expect(t3).toHaveTextContent("TakeAHikeTees");
  expect(t3).toHaveTextContent("C:/shop");
  expect(within(t3).queryByRole("button", { name: "Set up" })).toBeNull();
});

it("marks the Design agent tab red and sets up the T3 project", async () => {
  vi.mocked(t3Api.getT3ProjectStatus).mockResolvedValue(NOT_SET_UP);
  const setUp = vi.spyOn(t3Api, "setUpT3Project").mockResolvedValue({
    ...NOT_SET_UP,
    gaps: [NO_T3],
  });
  const panel = await open();
  const agentTab = within(panel).getByRole("tab", { name: /Design agent/ });
  await waitFor(() =>
    expect(within(agentTab).getByRole("img")).toHaveAccessibleName("Design runs can't start"),
  );
  fireEvent.click(agentTab);
  const t3 = within(panel).getByRole("region", { name: "T3 project" });
  expect(within(t3).getByRole("status")).toHaveTextContent("Needs setup");
  expect(within(t3).getByText("No T3 Code project for this workspace yet.")).toBeTruthy();

  fireEvent.click(within(t3).getByRole("button", { name: "Set up" }));

  expect(within(t3).getByRole("status")).toHaveTextContent("Setting up…");
  await waitFor(() =>
    expect(within(t3).queryByText("No T3 Code project for this workspace yet.")).toBeNull(),
  );
  expect(setUp).toHaveBeenCalledOnce();
  expect(within(t3).getByText("The app can't find t3.")).toBeTruthy();
  expect(within(t3).queryByRole("button", { name: "Set up" })).toBeNull();
});

it("shows why the T3 project couldn't be checked", async () => {
  vi.mocked(t3Api.getT3ProjectStatus).mockRejectedValue(
    new Error("Could not check the T3 project"),
  );
  const agent = await openAgent();

  const t3 = within(agent).getByRole("region", { name: "T3 project" });
  expect(await within(t3).findByRole("alert")).toHaveTextContent("Could not check");
});

it("shows a refusal from settings.yaml's validation", async () => {
  save.mockResolvedValue({
    kind: "refused",
    message: "settings.yaml has 1 problem",
    fieldErrors: { custom_designs: "Value error, print_anyway_after_hours is shorter" },
  } satisfies SettingsOutcome);
  const panel = await open();

  edit(field(panel, "Reply within, hours"), "30");

  expect(await within(panel).findByRole("alert")).toHaveTextContent(
    "print_anyway_after_hours is shorter",
  );
});
