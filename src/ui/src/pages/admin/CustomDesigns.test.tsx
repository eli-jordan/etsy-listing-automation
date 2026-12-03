import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from "vitest";
import * as messagesApi from "../../api/buyerMessages";
import type { BuyerMessages, BuyerMessageTemplate } from "../../api/buyerMessages";
import * as t3Api from "../../api/t3Project";
import type { T3ProjectStatus } from "../../api/t3Project";
import * as api from "../../api/workspaceSettings";
import type { SettingsOutcome, WorkspaceSettings } from "../../api/workspaceSettings";
import { CUSTOM_DESIGNS, CUSTOM_DESIGNS_FIELDS } from "../../test/customDesigns";
import { SettingsPanel } from "./SettingsPanel";

// Plan PR 20: the Admin page's Custom designs panel (technical design, *Shop-wide settings*;
// interactions, *Open questions*: processing time and the provider order live here).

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

const template = (over: Partial<BuyerMessageTemplate> = {}): BuyerMessageTemplate => ({
  kind: "proof",
  ref: "common-copy/buyer-message-proof.md",
  revision: "r1",
  title: "Proof",
  summary: "Drafted when the seller sends the first proof.",
  body: "Hi {buyer_first_name},\n\nHere is the proof.",
  problem: null,
  ...over,
});
const MESSAGES: BuyerMessages = {
  placeholders: ["{buyer_first_name}", "{reply_within}"],
  templates: [
    template(),
    template({ kind: "reminder", ref: "common-copy/buyer-message-reminder.md", title: "Reminder" }),
  ],
};

const PRICE = "Extra revision price (USD, quoted to the buyer)";
const RESERVE = "Keep for using Kittl yourself (credits per day)";
const READY: T3ProjectStatus = { root: "C:/shop", ready: true, gaps: [] };
const NO_T3 = { key: "command:t3", message: "The app can't find t3.", fixable: false };
const NOT_SET_UP: T3ProjectStatus = {
  root: "C:/shop",
  ready: false,
  gaps: [
    { key: "note", message: "AGENTS.md doesn't name the etsy-listings repo.", fixable: true },
    NO_T3,
  ],
};

let save: MockInstance<typeof api.saveSettings>;
let saveMessage: MockInstance<typeof messagesApi.saveBuyerMessage>;
beforeEach(() => {
  vi.spyOn(api, "getModelCatalogs").mockResolvedValue({ cache_seconds: 1800, providers: {} });
  save = vi
    .spyOn(api, "saveSettings")
    .mockResolvedValue({ kind: "saved", settings: settings({ revision: "s2" }) });
  vi.spyOn(messagesApi, "getBuyerMessages").mockResolvedValue(MESSAGES);
  vi.spyOn(t3Api, "getT3ProjectStatus").mockResolvedValue(READY);
  saveMessage = vi
    .spyOn(messagesApi, "saveBuyerMessage")
    .mockImplementation(async (kind, _revision, body) => ({
      kind: "saved",
      template: template({ kind, body, revision: "r2" }),
    }));
});
afterEach(() => vi.restoreAllMocks());

async function open(loaded = settings()) {
  vi.spyOn(api, "getSettings").mockResolvedValue(loaded);
  render(<SettingsPanel section="custom" />);
  return screen.findByRole("region", { name: "Custom designs" });
}

function edit(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
}

it("shows the saved settings, the processing time and the provider order", async () => {
  const panel = await open();

  expect(within(panel).getByLabelText("Reply within (hours)")).toHaveValue(24);
  expect(within(panel).getByLabelText("Print anyway after (hours)")).toHaveValue(48);
  expect(within(panel).getByLabelText("Free revisions")).toHaveValue(2);
  expect(panel).toHaveTextContent("3 to 7 business days, made to order");
  const order = within(panel).getByLabelText("Provider order");
  expect(order).toHaveValue("kittl,kie");
  expect(within(order).getByRole("option", { selected: true })).toHaveTextContent(
    "Kittl, then Kie when Kittl is out of credits",
  );
  expect(within(panel).getByLabelText(RESERVE)).toHaveValue(10);
  expect(within(panel).getByLabelText("Design runs at once")).toHaveValue(10);
  expect(within(panel).getByLabelText("Run time limit (minutes)")).toHaveValue(20);
  expect(within(panel).getByLabelText("Generations per run")).toHaveValue(8);
  expect(within(panel).getByLabelText("Spend per run ($)")).toHaveValue(0.6);
  expect(within(panel).getByLabelText("Upscaler model")).toHaveValue("realesrgan-x4plus");
  expect(within(panel).getByLabelText("Semi-transparent share (%)")).toHaveValue(2.5);
});

it("saves a changed value when the field is left, and only that value", async () => {
  const panel = await open();

  edit(within(panel).getByLabelText("Reply within (hours)"), "12");

  await waitFor(() =>
    expect(save).toHaveBeenCalledWith("s1", { custom_designs: { reply_within_hours: 12 } }),
  );
});

it("saves the extra revision price, quoted to the buyer in US dollars", async () => {
  const panel = await open();
  const field = within(panel).getByLabelText(PRICE);
  expect(field).toHaveValue(5.5);

  edit(field, "7.25");

  await waitFor(() =>
    expect(save).toHaveBeenCalledWith("s1", { custom_designs: { extra_revision_price: 7.25 } }),
  );
});

it("clears the extra revision price, so the message says a small fee", async () => {
  const panel = await open();

  edit(within(panel).getByLabelText(PRICE), "");

  await waitFor(() =>
    expect(save).toHaveBeenCalledWith("s1", { custom_designs: { extra_revision_price: null } }),
  );
});

it("shows a cleared extra revision price as empty", async () => {
  const panel = await open(
    settings({ custom_designs: { ...CUSTOM_DESIGNS, extra_revision_price: null } }),
  );

  expect(within(panel).getByLabelText(PRICE)).toHaveValue(null);
});

it("leaving a field unchanged saves nothing", async () => {
  const panel = await open();

  edit(within(panel).getByLabelText("Free revisions"), "2");

  expect(save).not.toHaveBeenCalled();
});

it("refuses printing anyway before the stated reply time without saving", async () => {
  const panel = await open();
  const field = within(panel).getByLabelText("Print anyway after (hours)");

  edit(field, "12");

  expect(within(panel).getByRole("alert")).toHaveTextContent(
    "At least the reply time (24 hours), so a design never prints before the buyer could reply.",
  );
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(save).not.toHaveBeenCalled();
});

it.each([
  ["Free revisions", "-1", "A whole number, 0 or more."],
  ["Design runs at once", "0", "A whole number, 1 or more."],
  ["Generations per run", "2.5", "A whole number, 1 or more."],
  ["Spend per run ($)", "-1", "An amount of 0 or more."],
  ["Semi-transparent share (%)", "0", "More than 0 and at most 100."],
  [PRICE, "0", "An amount more than 0, with at most two decimals."],
  [PRICE, "4.999", "An amount more than 0, with at most two decimals."],
])("refuses %s of %s", async (label, value, message) => {
  const panel = await open();

  edit(within(panel).getByLabelText(label), value);

  expect(within(panel).getByRole("alert")).toHaveTextContent(message);
  expect(save).not.toHaveBeenCalled();
});

it("saves the nested values under their section", async () => {
  const panel = await open();

  edit(within(panel).getByLabelText("Spend per run ($)"), "0.75");
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith("s1", { custom_designs: { budget: { max_spend: 0.75 } } }),
  );
  edit(within(panel).getByLabelText("Semi-transparent share (%)"), "3");
  await waitFor(() =>
    expect(save).toHaveBeenLastCalledWith("s2", {
      custom_designs: {
        budget: { max_spend: 0.75 },
        print_files: { semi_transparent_limit: 0.03 },
      },
    }),
  );
});

it("carries a change whose save failed in the next save, so it isn't lost", async () => {
  save.mockResolvedValueOnce({
    kind: "refused",
    message: "Not saved",
    fieldErrors: {},
  } satisfies SettingsOutcome);
  const panel = await open();

  edit(within(panel).getByLabelText("T3 project"), "studio");
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  edit(within(panel).getByLabelText("Design runs at once"), "2");

  await waitFor(() =>
    expect(save).toHaveBeenLastCalledWith(expect.any(String), {
      custom_designs: { design_runs: { t3_project: "studio", max_concurrent: 2 } },
    }),
  );
});

it("saves the provider order and the upscaler model when picked", async () => {
  const panel = await open();

  fireEvent.change(within(panel).getByLabelText("Provider order"), {
    target: { value: "kie,kittl" },
  });
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith("s1", { custom_designs: { providers: ["kie", "kittl"] } }),
  );
  fireEvent.change(within(panel).getByLabelText("Upscaler model"), {
    target: { value: "realesrgan-x4plus-anime" },
  });
  await waitFor(() =>
    expect(save).toHaveBeenLastCalledWith("s2", {
      custom_designs: {
        providers: ["kie", "kittl"],
        upscaler: { model: "realesrgan-x4plus-anime" },
      },
    }),
  );
});

it("saves the Kittl reserve, where 0 turns it off, and refuses less", async () => {
  const panel = await open();
  const field = within(panel).getByLabelText(RESERVE);

  edit(field, "-1");
  expect(within(panel).getByRole("alert")).toHaveTextContent("A whole number, 0 or more.");
  expect(save).not.toHaveBeenCalled();

  edit(field, "0");
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith("s1", { custom_designs: { kittl_reserve_per_day: 0 } }),
  );
});

it("an empty T3 project saves as none", async () => {
  const loaded = settings({
    custom_designs: {
      ...CUSTOM_DESIGNS,
      design_runs: { max_concurrent: 10, timeout_minutes: 20, options: {}, t3_project: "shop" },
    },
  });
  const panel = await open(loaded);

  edit(within(panel).getByLabelText("T3 project"), " ");

  await waitFor(() =>
    expect(save).toHaveBeenCalledWith("s1", {
      custom_designs: { design_runs: { t3_project: null } },
    }),
  );
});

it("shows a refusal from settings.yaml's validation", async () => {
  save.mockResolvedValue({
    kind: "refused",
    message: "settings.yaml has 1 problem",
    fieldErrors: { custom_designs: "Value error, print_anyway_after_hours is shorter" },
  } satisfies SettingsOutcome);
  const panel = await open();

  edit(within(panel).getByLabelText("Reply within (hours)"), "30");

  expect(await within(panel).findByRole("alert")).toHaveTextContent(
    "print_anyway_after_hours is shorter",
  );
});

/** Once the templates have loaded: the section shows before they arrive. */
async function openMessages() {
  await open();
  const messages = await screen.findByRole("region", { name: "Buyer messages" });
  await within(messages).findByLabelText("Proof");
  return messages;
}

it("lists each buyer message template with its file and placeholders", async () => {
  const messages = await openMessages();

  expect(within(messages).getByLabelText("Proof")).toHaveValue(
    "Hi {buyer_first_name},\n\nHere is the proof.",
  );
  expect(within(messages).getByLabelText("Reminder")).toBeInTheDocument();
  expect(messages).toHaveTextContent("common-copy/buyer-message-proof.md");
  expect(messages).toHaveTextContent("{buyer_first_name}");
  expect(messages).toHaveTextContent("{reply_within}");
});

it("saves an edited template when the field is left, with the revision it read", async () => {
  const messages = await openMessages();
  const proof = within(messages).getByLabelText("Proof");

  edit(proof, "Hi {buyer_first_name}, your proof.");

  await waitFor(() =>
    expect(saveMessage).toHaveBeenCalledWith("proof", "r1", "Hi {buyer_first_name}, your proof."),
  );
  expect(await within(messages).findByText("Saved")).toBeInTheDocument();
  edit(proof, "Hi again.");
  await waitFor(() => expect(saveMessage).toHaveBeenLastCalledWith("proof", "r2", "Hi again."));
});

it("shows why a template was refused and keeps the text", async () => {
  saveMessage.mockResolvedValue({
    kind: "refused",
    message: "settings.yaml has 1 problem",
    fieldErrors: { body: "unknown placeholder {first_name}" },
  });
  const messages = await openMessages();
  const proof = within(messages).getByLabelText("Proof");

  edit(proof, "Hi {first_name}");

  expect(await within(messages).findByRole("alert")).toHaveTextContent(
    "unknown placeholder {first_name}",
  );
  expect(proof).toHaveValue("Hi {first_name}");
});

it("a template changed on disk asks for a reload before saving again", async () => {
  saveMessage.mockResolvedValue({ kind: "stale", message: "changed" });
  const messages = await openMessages();

  edit(within(messages).getByLabelText("Proof"), "Mine");

  expect(await within(messages).findByRole("alert")).toHaveTextContent(
    "The file changed on disk. Nothing was overwritten.",
  );
  fireEvent.click(within(messages).getByRole("button", { name: "Reload messages" }));
  await waitFor(() => expect(messagesApi.getBuyerMessages).toHaveBeenCalledTimes(2));
});

it("says the T3 project is ready when nothing is missing", async () => {
  const panel = await open();

  const setup = within(panel).getByRole("group", { name: "T3 project setup" });
  expect(await within(setup).findByRole("status")).toHaveTextContent("Ready");
  expect(within(setup).queryByRole("button", { name: "Set up" })).toBeNull();
});

it("lists what the T3 project lacks and sets it up", async () => {
  vi.mocked(t3Api.getT3ProjectStatus).mockResolvedValue(NOT_SET_UP);
  const setUp = vi.spyOn(t3Api, "setUpT3Project").mockResolvedValue({
    ...NOT_SET_UP,
    gaps: [NO_T3],
  });
  const panel = await open();
  const setup = within(panel).getByRole("group", { name: "T3 project setup" });
  expect(
    await within(setup).findByText("AGENTS.md doesn't name the etsy-listings repo."),
  ).toBeTruthy();

  fireEvent.click(within(setup).getByRole("button", { name: "Set up" }));

  await waitFor(() =>
    expect(within(setup).queryByText("AGENTS.md doesn't name the etsy-listings repo.")).toBeNull(),
  );
  expect(setUp).toHaveBeenCalledOnce();
  expect(within(setup).getByText("The app can't find t3.")).toBeTruthy();
  expect(within(setup).queryByRole("button", { name: "Set up" })).toBeNull();
});

it("shows why the T3 project couldn't be checked", async () => {
  vi.mocked(t3Api.getT3ProjectStatus).mockRejectedValue(
    new Error("Could not check the T3 project"),
  );
  const panel = await open();

  const setup = within(panel).getByRole("group", { name: "T3 project setup" });
  expect(await within(setup).findByRole("alert")).toHaveTextContent("Could not check");
});
