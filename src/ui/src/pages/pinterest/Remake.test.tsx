import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderAt } from "../../test/router";
import { pinWeek, reviewPin, serveWeek, sevenPins } from "../../test/pinterest";
import { PinterestPage } from "./PinterestPage";

// AI scenes in review (interactions, *Pin details*; plan, PR 10): AI model shot and AI flat
// lay in Change image, Edit prompt, Remaking…, Prompt used, and the choices disabled once the
// month's scenes are used up.

const AGENT_PROMPT =
  "Setting: a sunlit city park\nPerson: a woman in her 30s\nProps: a coffee\nMood: warm";

function scenePin() {
  return reviewPin({
    id: "p1",
    listing_name: "listing-1",
    pattern: "model",
    source: { scene: ".state/pinterest/2026-12-28/scenes/a.png", prompt: AGENT_PROMPT },
  });
}

function renderWeek() {
  return renderAt("/pinterest", { "/pinterest": <PinterestPage /> });
}

const panel = () => screen.getByRole("complementary");

async function openChangeImage() {
  const tabs = await within(await screen.findByRole("complementary")).findByRole("tablist", {
    name: "Pin",
  });
  fireEvent.click(within(tabs).getByRole("tab", { name: "Details" }));
  fireEvent.click(await within(panel()).findByRole("button", { name: "Change image" }));
}

describe("PinterestPage: AI scenes", () => {
  it("offers AI model shot and AI flat lay, each using one of the scenes left", async () => {
    serveWeek(pinWeek(sevenPins()));
    renderWeek();

    await openChangeImage();

    const model = await screen.findByRole("menuitem", { name: /AI model shot/ });
    expect(model).toBeEnabled();
    expect(model).toHaveTextContent("Uses 1 of 11 scenes left this month");
    expect(screen.getByRole("menuitem", { name: /AI flat lay/ })).toBeEnabled();
  });

  it("disables the AI choices when the month's scenes are used up", async () => {
    serveWeek(pinWeek(sevenPins()), 0);
    renderWeek();

    await openChangeImage();

    const model = await screen.findByRole("menuitem", { name: /AI model shot/ });
    expect(model).toBeDisabled();
    expect(model).toHaveTextContent("No AI scenes left until Jan 1");
    expect(screen.getByRole("menuitem", { name: /AI flat lay/ })).toBeDisabled();
    expect(screen.getByRole("menuitem", { name: "Mockup 1" })).toBeEnabled();
  });

  it("edits the prompt, prefilled from the agent's, and Make it sends the remake", async () => {
    const pins = [scenePin(), ...sevenPins().slice(1)];
    const server = serveWeek(pinWeek(pins));
    server.on("POST", "/api/pinterest/pins/{pin}/remake", () => ({
      ...scenePin(),
      remaking: {
        pattern: "model",
        prompt: "Setting: a snowy cabin",
        sent_at: "2026-12-26T10:00:00Z",
        deadline: null,
      },
    }));
    renderWeek();

    await openChangeImage();
    fireEvent.click(await screen.findByRole("menuitem", { name: /AI model shot/ }));

    expect(await screen.findByText("Edit prompt · AI model shot")).toBeInTheDocument();
    expect(screen.getByLabelText("Setting")).toHaveValue("a sunlit city park");
    expect(screen.getByLabelText("Person")).toHaveValue("a woman in her 30s");
    expect(screen.getByLabelText("Props")).toHaveValue("a coffee");
    expect(screen.getByLabelText("Mood")).toHaveValue("warm");
    expect(screen.getByText(/print is placed from the listing's print file/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Setting"), { target: { value: "a snowy cabin" } });
    fireEvent.click(screen.getByRole("button", { name: "Make it" }));

    await waitFor(() =>
      expect(server.sent("POST", "/api/pinterest/pins/p1/remake")[0]?.body).toEqual({
        pattern: "model",
        prompt: {
          setting: "a snowy cabin",
          person: "a woman in her 30s",
          props: "a coffee",
          mood: "warm",
        },
      }),
    );
    const monday = await screen.findByRole("button", { name: /^Monday Dec 28: / });
    // The row's thumbnail is too small for words: a named spinner, the words in a chip.
    const spinner = await within(monday).findByRole("status", { name: "Remaking…" });
    expect(spinner.textContent).toBe("");
    expect(within(monday).getByText("Remaking…")).toHaveClass("tag");
    expect(within(monday).getByRole("button", { name: "Approve" })).toBeDisabled();
    expect(within(panel()).getByRole("button", { name: "Remaking…" })).toBeDisabled();
  });

  it("asks a flat lay for no person, and Back returns to the choices", async () => {
    serveWeek(pinWeek(sevenPins()));
    renderWeek();

    await openChangeImage();
    fireEvent.click(await screen.findByRole("menuitem", { name: /AI flat lay/ }));

    expect(await screen.findByText("Edit prompt · AI flat lay")).toBeInTheDocument();
    expect(screen.queryByLabelText("Person")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("menuitem", { name: "Mockup 1" })).toBeInTheDocument();
  });

  it("shows the prompt an AI scene was made with", async () => {
    serveWeek(pinWeek([scenePin(), ...sevenPins().slice(1)]));
    renderWeek();

    const tabs = await within(await screen.findByRole("complementary")).findByRole("tablist", {
      name: "Pin",
    });
    fireEvent.click(within(tabs).getByRole("tab", { name: "Details" }));

    const used = await within(panel()).findByRole("group", { name: "Prompt used" });
    expect(used).toHaveTextContent("Setting: a sunlit city park");
    fireEvent.click(within(used).getByRole("button", { name: "Show all" }));
    expect(within(used).getByRole("button", { name: "Show less" })).toBeInTheDocument();
  });
});
