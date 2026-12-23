import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { delivered, refusal } from "../../test/api";
import { answerOrder, fakeOrderPage, renderOrderPage } from "../../test/orderPage";
import {
  choosingPage,
  orderPage,
  presentation,
  stepMessage,
  TWO_VERSIONS,
} from "../../test/orders";

/** Choosing between an order's versions: every one on the shirt, one picked, and the Next card's
 * button naming it. */

const PICK = "/api/orders/{receipt}/current-version";
const SENT = "/api/orders/4271093384/current-version";

fakeOrderPage();

const versions = () => screen.findByRole("radiogroup", { name: "Versions" });
const radio = (name: string) => screen.getByRole("radio", { name });
const tile = (name: string) => within(screen.getByRole("group", { name }));
const nextStep = () => within(screen.getByRole("region", { name: "Next step" }));
const mockupsOf = (picture: HTMLElement) => new URL(picture.getAttribute("src") ?? "", "https://x");

/** Answers picks by hand. */
function byHand(server: ReturnType<typeof renderOrderPage>) {
  const answers: ((reply: unknown) => void)[] = [];
  server.on("POST", PICK, () => new Promise((resolve) => answers.push(resolve)));
  return async (reply: unknown) => {
    await waitFor(() => expect(answers.length).toBeGreaterThan(0));
    await act(async () => {
      answers.shift()?.(reply);
      await delivered();
    });
  };
}

describe("an order with more than one version to pick from", () => {
  it("shows every one on the shirt, with its name, its model and its own warning", async () => {
    renderOrderPage(choosingPage());

    expect(within(await versions()).getAllByRole("radio")).toHaveLength(2);
    expect(radio("Candidate A")).toBeChecked();
    expect(radio("Candidate B")).not.toBeChecked();
    for (const [name, version, model] of [
      ["Candidate A", "v1", "GPT Image 2"],
      ["Candidate B", "v2", "Nano Banana 2.1"],
    ] as const) {
      const mockup = mockupsOf(
        tile(name).getByRole("img", { name: `${name} on the Ivory mockup` }),
      );
      expect(mockup.pathname).toBe("/api/mockup-preview");
      expect(mockup.searchParams.get("design")).toBe(`orders/4271093384/versions/${version}.png`);
      expect(mockup.searchParams.get("scale")).toBe("editor");
      expect(tile(name).getByText(model)).toBeInTheDocument();
    }
    expect(tile("Candidate B").getByText("Stray text in the corner")).toBeInTheDocument();
    expect(screen.getAllByText("Stray text in the corner")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Edit design" })).not.toBeInTheDocument();
  });

  it("changes the ring, the tick and the button on the press, and sends only once saved", async () => {
    const server = renderOrderPage(choosingPage());
    const answer = byHand(server);
    await versions();
    expect(nextStep().getByRole("button", { name: "Send Candidate A to Hannah" })).toBeEnabled();

    await userEvent.click(radio("Candidate B"));

    expect(radio("Candidate B")).toBeChecked();
    expect(radio("Candidate A")).not.toBeChecked();
    expect(nextStep().getByRole("button", { name: "Send Candidate B to Hannah" })).toBeDisabled();
    await answer(choosingPage("v2"));
    expect(server.sent("POST", SENT)[0]?.body).toEqual({ version: "v2" });
    expect(radio("Candidate B")).toBeChecked();
    expect(nextStep().getByRole("button", { name: "Send Candidate B to Hannah" })).toBeEnabled();
  });

  it("names the picked version on the button to its message, which goes only once saved", async () => {
    const attachments = [{ role: "design" as const, url: "/the-full-size-design" }];
    const drafted = (current: string, name: string) => {
      const page = choosingPage(current);
      const message = stepMessage("review", { kind: "proof", review: `Review ${name}` });
      return {
        ...page,
        next_step: { ...page.next_step, message },
        draft: { kind: "proof" as const, tag: "Proof", text: `Here is ${name}`, attachments },
      };
    };
    const answer = byHand(renderOrderPage(drafted("v1", "Candidate A")));
    await versions();
    const send = () => screen.getByRole("button", { name: "Send" });
    const picture = () => screen.getByRole("img", { name: "The design" }).getAttribute("src");
    expect(picture()).toMatch(/v1\.png\?thumbnail/);
    expect(nextStep().getByRole("button", { name: "Review Candidate A ↓" })).toBeEnabled();
    expect(send()).toBeEnabled();

    await userEvent.click(radio("Candidate B"));

    expect(nextStep().getByRole("button", { name: "Review Candidate B ↓" })).toBeInTheDocument();
    expect(send()).toBeDisabled();
    expect(picture()).toMatch(/v2\.png\?thumbnail/);
    await answer(drafted("v2", "Candidate B"));
    expect(send()).toBeEnabled();
    expect(screen.getByText("Here is Candidate B")).toBeInTheDocument();
  });

  it("goes back to the version before when the server refuses, and says why", async () => {
    const answer = byHand(renderOrderPage(choosingPage()));
    await versions();

    await userEvent.click(radio("Candidate B"));
    await answer(refusal(409, "The proof was already sent."));

    expect(await screen.findByRole("alert")).toHaveTextContent("The proof was already sent.");
    expect(radio("Candidate A")).toBeChecked();
    expect(nextStep().getByRole("button", { name: "Send Candidate A to Hannah" })).toBeEnabled();
  });

  it("picks with the arrow keys, round from the last to the first", async () => {
    const server = renderOrderPage(choosingPage());
    server.on("POST", PICK, ({ body }) => choosingPage((body as { version: string }).version));
    await versions();
    expect(radio("Candidate B")).toHaveAttribute("tabindex", "-1");

    radio("Candidate A").focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(radio("Candidate B")).toHaveFocus();
    expect(radio("Candidate B")).toBeChecked();
    await userEvent.keyboard("{ArrowDown}");
    expect(radio("Candidate A")).toHaveFocus();
    expect(radio("Candidate A")).toBeChecked();
    await userEvent.keyboard("{ArrowLeft}");
    expect(radio("Candidate B")).toBeChecked();
    await waitFor(() => expect(server.sent("POST", SENT).at(-1)?.body).toEqual({ version: "v2" }));
  });

  it("opens the picked shirt full size, or any version's design", async () => {
    const server = renderOrderPage(choosingPage());
    await versions();

    await userEvent.click(radio("Candidate A"));
    let dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("Candidate A · Ivory mockup")).toBeInTheDocument();
    await userEvent.keyboard("{ArrowLeft}");
    expect(dialog.getByText("Candidate A · design")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    await userEvent.click(
      screen.getByRole("button", { name: "View Candidate B's design full size" }),
    );
    dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("Candidate B · design")).toBeInTheDocument();
    expect(server.sent("POST", SENT)).toEqual([]);
  });

  it("puts Adjust and Refine on the picked one, which open the tools", async () => {
    renderOrderPage(choosingPage());
    await versions();
    expect(tile("Candidate B").queryByRole("button", { name: /Adjust|Refine/ })).toBeNull();

    await userEvent.click(tile("Candidate A").getByRole("button", { name: /^Adjust/ }));
    expect(screen.getByRole("dialog", { name: "Mockup" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(tile("Candidate A").getByRole("button", { name: /^Refine/ }));
    expect(screen.getByRole("dialog", { name: "Design editor" })).toBeInTheDocument();
  });

  it("leaves Adjust and Refine out when the tools don't allow them", async () => {
    renderOrderPage(choosingPage("v1", TWO_VERSIONS, { tools: { edit_pills: false } }));

    await versions();
    expect(tile("Candidate A").queryByRole("button", { name: /Adjust|Refine/ })).toBeNull();
  });

  it("picks none until the seller has, and the keyboard starts at the first", async () => {
    renderOrderPage(choosingPage(null));

    expect(within(await versions()).queryByRole("radio", { checked: true })).toBeNull();
    expect(radio("Candidate A")).toHaveAttribute("tabindex", "0");
  });

  it("shows the design in the shirt's place where there is no mockup of it", async () => {
    renderOrderPage(choosingPage("v1", TWO_VERSIONS, { listing_mockup: null }));
    await versions();

    const design = tile("Candidate A").getByRole("img", { name: "Candidate A" });
    expect(design.getAttribute("src")).toContain("versions%2Fv1.png?editor=1");
    expect(screen.getAllByText("No proof mockup yet")).toHaveLength(2);
  });

  it("says so when a mockup can't be drawn, and shows the design", async () => {
    renderOrderPage(choosingPage());
    await versions();

    fireEvent.error(tile("Candidate B").getByRole("img", { name: /mockup/ }));

    expect(tile("Candidate B").getByText("No mockup photo in Ivory")).toBeInTheDocument();
    expect(tile("Candidate B").getByRole("img", { name: "Candidate B" })).toBeInTheDocument();
    expect(tile("Candidate A").getByRole("img", { name: /mockup/ })).toBeInTheDocument();
  });

  it("follows the server when a proof is sent while a pick is on its way", async () => {
    const server = renderOrderPage(choosingPage());
    const answer = byHand(server);
    await versions();
    await userEvent.click(radio("Candidate B"));
    const sent = orderPage(
      { status: "proof_sent", versions: TWO_VERSIONS },
      { presentation: presentation({ tools: { can_pick: false } }) },
    );
    answerOrder(server, sent);

    await answer(refusal(409, "The proof was already sent."));

    expect(await screen.findByRole("img", { name: "Candidate A" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Candidate B/ })).toBeDisabled();
  });
});

describe("an order with nothing to choose", () => {
  it.each([
    ["one version", {}],
    ["its choice made", { status: "proof_sent" as const, versions: TWO_VERSIONS }],
  ])("shows its design beside its mockup: %s", async (_, order) => {
    renderOrderPage(orderPage(order));

    expect(await screen.findByRole("img", { name: "Candidate A" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit design" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit mockup" })).toBeInTheDocument();
  });
});
