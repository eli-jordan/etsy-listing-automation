import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../src/api/listingMessages";
import { fakeListingMessages as fake } from "./_fakeApi";
import { ListingPrototype } from "./_Prototype";

const show = async () => {
  render(
    <MemoryRouter>
      <ListingPrototype />
    </MemoryRouter>,
  );
  await screen.findByRole("list", { name: "Buyer messages" });
};
const message = (name: RegExp) =>
  fireEvent.click(within(screen.getByRole("list", { name: "Buyer messages" })).getByRole("button", { name }));
const view = (name: "Preview" | "Edit") =>
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "View" })).getByRole("radio", { name }));
const sample = (name: string) =>
  fireEvent.click(within(screen.getAllByRole("radiogroup", { name: "Sample order" })[0]).getByRole("radio", { name }));
const openSource = () => fireEvent.click(screen.getByRole("button", { expanded: false, name: /common-copy|Written for this listing/ }));

beforeEach(() => {
  vi.spyOn(api, "getListingMessages").mockImplementation(async () => fake.read());
  vi.spyOn(api, "previewMessage").mockImplementation(async (_l, _k, text, sample) =>
    fake.preview(text, sample),
  );
  vi.spyOn(api, "saveMessageFile").mockImplementation(async (_l, f, body) =>
    fake.write("files/save", { ref: f.ref, body }),
  );
  vi.spyOn(api, "createMessageFile").mockImplementation(async (_l, kind, body) =>
    fake.write("files", { kind, body }),
  );
  vi.spyOn(api, "addMessageTarget").mockImplementation(async (_l, f) =>
    fake.write("files/target", { ref: f.ref }),
  );
  vi.spyOn(api, "resetMessageFile").mockImplementation(async (_l, f) =>
    fake.write("files/reset", { ref: f.ref }),
  );
});

describe("Listing buyer messages, clickable", () => {
  it("opens on the listing's own proof, filled from its samples and question answers", async () => {
    await show();

    expect(screen.getByRole("tab", { name: "Buyer messages" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: /Written for this listing/ })).toBeInTheDocument();
    expect(await screen.findByText("BISCUIT")).toBeInTheDocument();

    sample("Frenchie · no name");
    expect(await screen.findByText("1 line left out: this order has no value for it.")).toBeInTheDocument();
    expect(screen.queryByText(/The banner reads/)).toBeNull();
  });

  it("inserts the listing's question answers as placeholders", async () => {
    await show();
    view("Edit");

    const text = screen.getByLabelText("Proof text") as HTMLTextAreaElement;
    text.setSelectionRange(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Badge colour" }));
    expect(text.value.startsWith("{badge_colour}Hi")).toBe(true);
  });

  it("warns that a shared file changes other listings, and copies it to this listing", async () => {
    await show();
    message(/Revised proof You send a revision/);
    view("Edit");

    expect(screen.getByRole("note")).toHaveTextContent("6 custom listings use Revised proof.");
    fireEvent.click(screen.getByRole("button", { name: "Edit for this listing only" }));

    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.getByRole("button", { name: /Written for this listing/ })).toBeInTheDocument();
    expect((screen.getByLabelText("Revised proof text") as HTMLTextAreaElement).value).toContain(
      "Here is the revised design",
    );
    const item = within(screen.getByRole("list", { name: "Buyer messages" })).getByRole("button", {
      name: /Revised proof You send a revision/,
    });
    expect(within(item).getByText("This listing")).toBeInTheDocument();
  });

  it("finds a common-copy file by search and uses it for this listing", async () => {
    await show();
    openSource();
    fireEvent.change(screen.getByLabelText("Search common copy"), { target: { value: "holiday" } });

    const options = within(screen.getByRole("listbox", { name: "Message text sources" })).getAllByRole("option");
    expect(options).toHaveLength(2);
    fireEvent.click(screen.getByRole("option", { name: "Proof, holiday rush" }));

    expect(screen.getByRole("button", { name: /Proof, holiday rush common-copy/ })).toBeInTheDocument();
    expect(await screen.findByText(/arrives before Christmas/)).toBeInTheDocument();
  });

  it("goes back to the shop default from text written for this listing", async () => {
    await show();
    view("Edit");
    fireEvent.click(screen.getByRole("button", { name: "Use the shop default" }));

    expect(screen.getByRole("button", { name: /common-copy\/buyer-message-proof\.md/ })).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("6 custom listings use Proof.");
  });

  it("makes a new common-copy file from the current text", async () => {
    await show();
    openSource();
    fireEvent.click(screen.getByRole("button", { name: "New common-copy file from this text" }));

    expect(
      await screen.findByRole("button", { name: /buyer-message-proof-2\.md · Only this listing/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Edit" })).toHaveAttribute("aria-checked", "true");
  });

  it("resets an edited shop file to its default", async () => {
    await show();
    message(/Printing notice/);
    view("Edit");

    const text = screen.getByLabelText("Printing notice text");
    fireEvent.change(text, { target: { value: "Printing now, {buyer_first_name}!" } });
    expect(screen.getAllByText("Edited")).toHaveLength(2);
    fireEvent.blur(text);
    await screen.findByText("Saved");
    fireEvent.click(screen.getByRole("button", { name: "Reset to default" }));
    await waitFor(() => expect(screen.queryAllByText("Edited")).toHaveLength(0));
  });
});
