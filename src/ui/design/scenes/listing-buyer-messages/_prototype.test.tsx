import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../src/api/listingMessages";
import * as files from "../../../src/api/messageFiles";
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
  vi.spyOn(files, "saveMessageFile").mockImplementation(async (_family, f, body) =>
    fake.write("files/save", { ref: f.ref, body }),
  );
  vi.spyOn(files, "createMessageFile").mockImplementation(async (_family, kind, body) =>
    fake.write("files", { kind, body }),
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
    message(/Reminder/);
    view("Edit");

    expect(screen.getByRole("note")).toHaveTextContent("2 custom listings use Reminder, friendly.");
    fireEvent.click(screen.getByRole("button", { name: "Edit for this listing only" }));

    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.getByRole("button", { name: /Written for this listing/ })).toBeInTheDocument();
    expect((screen.getByLabelText("Reminder text") as HTMLTextAreaElement).value).toContain(
      "friendly nudge",
    );
    const item = within(screen.getByRole("list", { name: "Buyer messages" })).getByRole("button", {
      name: /Reminder/,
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

    expect(
      screen.getByRole("button", { name: /common-copy\/buyer_messages\/default-proof\.md/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("Proof is the shop default");
  });

  it("makes a new common-copy file from the current text", async () => {
    await show();
    openSource();
    fireEvent.click(screen.getByRole("button", { name: "New common-copy file from this text" }));

    expect(
      await screen.findByRole("button", { name: /buyer_messages\/proof-2\.md/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Edit" })).toHaveAttribute("aria-checked", "true");
  });

  it("keeps a shop default read-only", async () => {
    await show();
    message(/Printing notice/);
    view("Edit");

    expect((screen.getByLabelText("Printing notice text") as HTMLTextAreaElement).readOnly).toBe(true);
    expect(screen.getByRole("note")).toHaveTextContent("Printing notice is the shop default");
  });
});
