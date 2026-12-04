import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CustomListing } from "../../../api/customListings";
import * as api from "../../../api/listingMessages";
import type { ListingBuyerMessages, MessageFile, MessageKind } from "../../../api/listingMessages";
import { must } from "../../../test/helpers";
import { listingDetail } from "../../../test/listings";
import type { ListingDetail } from "../../../types";
import { BuyerMessagesTab } from "./BuyerMessagesTab";

const KINDS: [MessageKind, string][] = [
  ["photo-request", "Photo request"],
  ["proof", "Proof"],
  ["revised-proof", "Revised proof"],
  ["extra-revised-proof", "Revised proof, first extra"],
  ["extra-revision-price", "Extra revision price"],
  ["reminder", "Reminder"],
  ["printing-notice", "Printing notice"],
];
const ref = (kind: string) => `common-copy/buyer_messages/default-${kind}.md`;

function file(over: Partial<MessageFile> & { ref: string; title: string }): MessageFile {
  return {
    summary: null,
    targets: ["buyer-message"],
    message: null,
    body: "",
    revision: "r1",
    default_body: null,
    edited: false,
    used_by_others: 0,
    ...over,
  };
}

const SEEDED = KINDS.map(([kind, title]) =>
  file({
    ref: ref(kind),
    title,
    body: `Hi {buyer_first_name}, the ${title.toLowerCase()}.`,
    default_body: `Hi {buyer_first_name}, the ${title.toLowerCase()}.`,
    used_by_others: 5,
  }),
);
const FILES = [
  ...SEEDED,
  file({
    ref: "common-copy/buyer-message-reminder-friendly.md",
    title: "Reminder, friendly",
    body: "Nudge",
  }),
  file({
    ref: "common-copy/buyer-message-proof-holiday.md",
    title: "Proof, holiday rush",
    summary: "The proof, with the Christmas cut-off date.",
    body: "Approved by 14 December, it arrives before Christmas.",
  }),
  file({
    ref: "common-copy/care.md",
    title: "Care instructions",
    targets: ["description"],
    body: "Wash cold.",
  }),
];
const OWN_PROOF = "Hi {buyer_first_name}\nThe banner reads {name}.\nThanks";

const DATA: ListingBuyerMessages = {
  kinds: KINDS.map(([kind, title]) => ({ kind, title, default_ref: ref(kind) })),
  messages: [],
  files: FILES,
  placeholders: {
    order: [
      { key: "buyer_first_name", label: "Buyer's first name" },
      { key: "shop_name", label: "Shop name" },
    ],
    questions: [
      { key: "name", label: "Name on the shirt" },
      { key: "badge_colour", label: "Badge colour" },
    ],
  },
  samples: [
    { id: "s1", label: "Golden · BISCUIT" },
    { id: "s2", label: "Frenchie · no name" },
  ],
};

const VALUES: Record<string, Record<string, string>> = {
  s1: { buyer_first_name: "Sarah", name: "BISCUIT", badge_colour: "gold" },
  s2: { buyer_first_name: "Tom", name: "", badge_colour: "silver" },
};

/** The server's fill rule, enough for the tab: a line with an empty placeholder is left out. */
function fakePreview(_listing: string, _kind: MessageKind, text: string, sample: string | null) {
  const values = VALUES[sample ?? ""] ?? {};
  const lines = text.split("\n");
  const kept = lines.filter((line) =>
    [...line.matchAll(/\{([a-z_]+)\}/g)].every((m) => (values[m[1] ?? ""] ?? "") !== ""),
  );
  return Promise.resolve({
    lines: kept.map((line) =>
      line
        .split(/(\{[a-z_]+\})/)
        .filter(Boolean)
        .map((part) => {
          const key = /^\{([a-z_]+)\}$/.exec(part)?.[1] ?? null;
          return { text: key ? (values[key] ?? "") : part, placeholder: key };
        }),
    ),
    dropped: lines.length - kept.length,
  });
}

function renderTab(
  messages: CustomListing["messages"] = {
    proof: { text: OWN_PROOF },
    reminder: { ref: "common-copy/buyer-message-reminder-friendly.md" },
  },
) {
  const saves: CustomListing[] = [];
  const flush = vi.fn();
  function Harness() {
    const [detail, setDetail] = useState<ListingDetail>(
      listingDetail({
        name: "western-pet-portrait",
        kind: "custom",
        custom: {
          brief: "",
          style_reference: null,
          questions: [],
          proofs: [],
          proof_mockup: null,
          messages,
        },
      }),
    );
    return (
      <BuyerMessagesTab
        detail={detail}
        onUpdate={(patch) => {
          saves.push(patch.custom as CustomListing);
          setDetail((d) => ({ ...d, ...patch }));
        }}
        onFlush={flush}
      />
    );
  }
  render(<Harness />);
  return { last: (): CustomListing => must(saves[saves.length - 1]), flush };
}

beforeEach(() => {
  vi.spyOn(api, "getListingMessages").mockResolvedValue(structuredClone(DATA));
  vi.spyOn(api, "previewMessage").mockImplementation(fakePreview);
});

afterEach(() => vi.restoreAllMocks());

const list = () => screen.getByRole("list", { name: "Buyer messages" });
const message = (name: RegExp) => fireEvent.click(within(list()).getByRole("button", { name }));
const view = (name: "Preview" | "Edit") =>
  fireEvent.click(
    within(screen.getByRole("radiogroup", { name: "View" })).getByRole("radio", { name }),
  );
const openSource = () =>
  fireEvent.click(
    screen.getByRole("button", { expanded: false, name: /common-copy|Written for this listing/ }),
  );

describe("Buyer messages tab", () => {
  it("opens on the listing's own proof, previewed from its samples", async () => {
    renderTab();

    expect(
      await screen.findByRole("button", { name: /Written for this listing/ }),
    ).toBeInTheDocument();
    expect(await screen.findByText("BISCUIT")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Frenchie · no name" }));
    expect(
      await screen.findByText("1 line left out: this order has no value for it."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/The banner reads/)).toBeNull();
  });

  it("tags each message with where its text comes from", async () => {
    renderTab();
    await screen.findByRole("button", { name: /Written for this listing/ });

    const tag = (name: RegExp) => within(within(list()).getByRole("button", { name })).getByText;
    expect(tag(/^2 Proof/)("This listing")).toBeInTheDocument();
    expect(tag(/Reminder/)("Reminder, friendly")).toBeInTheDocument();
    expect(tag(/Printing notice/)("Shop default")).toBeInTheDocument();
  });

  it("inserts a question placeholder at the caret and saves with the listing", async () => {
    const { last, flush } = renderTab();
    await screen.findByRole("button", { name: /Written for this listing/ });
    view("Edit");

    const text = screen.getByLabelText<HTMLTextAreaElement>("Proof text");
    text.setSelectionRange(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Badge colour" }));

    expect(text.value.startsWith("{badge_colour}Hi")).toBe(true);
    expect(last().messages?.proof?.text?.startsWith("{badge_colour}Hi")).toBe(true);
    expect(flush).toHaveBeenCalled();
  });

  it("warns that a shared file changes other listings, and copies it to this listing", async () => {
    const { last } = renderTab();
    await screen.findByRole("button", { name: /Written for this listing/ });
    message(/Revised proof You send a revision/);
    view("Edit");

    expect(screen.getByRole("note")).toHaveTextContent("6 custom listings use Revised proof.");
    fireEvent.click(screen.getByRole("button", { name: "Edit for this listing only" }));

    expect(screen.queryByRole("note")).toBeNull();
    expect(last().messages?.["revised-proof"]).toEqual({
      text: "Hi {buyer_first_name}, the revised proof.",
    });
    expect(
      within(within(list()).getByRole("button", { name: /Revised proof You send/ })).getByText(
        "This listing",
      ),
    ).toBeInTheDocument();
  });

  it("finds a common-copy file by search and uses it for this listing", async () => {
    const { last } = renderTab();
    await screen.findByRole("button", { name: /Written for this listing/ });
    openSource();
    fireEvent.change(screen.getByLabelText("Search common copy"), { target: { value: "holiday" } });

    const options = within(
      screen.getByRole("listbox", { name: "Message text sources" }),
    ).getAllByRole("option");
    expect(options).toHaveLength(2);
    fireEvent.click(screen.getByRole("option", { name: "Proof, holiday rush" }));

    expect(last().messages?.proof).toEqual({ ref: "common-copy/buyer-message-proof-holiday.md" });
    expect(await screen.findByText(/arrives before Christmas/)).toBeInTheDocument();
  });

  it("makes a description snippet a buyer message when it is picked", async () => {
    const target = vi.spyOn(api, "addMessageTarget").mockImplementation(async (_l, f) => ({
      ...f,
      targets: ["description", "buyer-message"],
      revision: "r2",
    }));
    const { last } = renderTab();
    await screen.findByRole("button", { name: /Written for this listing/ });
    openSource();

    expect(screen.getByRole("option", { name: "Care instructions" })).toHaveTextContent(
      "Not a message yet",
    );
    fireEvent.click(screen.getByRole("option", { name: "Care instructions" }));

    await waitFor(() => expect(last().messages?.proof).toEqual({ ref: "common-copy/care.md" }));
    expect(target).toHaveBeenCalledWith(
      "western-pet-portrait",
      expect.objectContaining({ ref: "common-copy/care.md" }),
    );
  });

  it("goes back to the shop default from text written for this listing", async () => {
    const { last } = renderTab();
    await screen.findByRole("button", { name: /Written for this listing/ });
    view("Edit");
    fireEvent.click(screen.getByRole("button", { name: "Use the shop default" }));

    expect(last().messages?.proof).toBeUndefined();
    expect(
      screen.getByRole("button", { name: /common-copy\/buyer_messages\/default-proof\.md/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("6 custom listings use Proof.");
  });

  it("makes a new common-copy file from the current text", async () => {
    const created = file({
      ref: "common-copy/buyer_messages/proof-2.md",
      title: "Proof 2",
      body: OWN_PROOF,
    });
    const create = vi.spyOn(api, "createMessageFile").mockResolvedValue(created);
    const { last } = renderTab();
    await screen.findByRole("button", { name: /Written for this listing/ });
    openSource();
    fireEvent.click(screen.getByRole("button", { name: "New common-copy file from this text" }));

    expect(
      await screen.findByRole("button", {
        name: /buyer_messages\/proof-2\.md · Only this listing/,
      }),
    ).toBeInTheDocument();
    expect(create).toHaveBeenCalledWith("western-pet-portrait", "proof", OWN_PROOF);
    expect(last().messages?.proof).toEqual({ ref: "common-copy/buyer_messages/proof-2.md" });
    expect(screen.getByRole("radio", { name: "Edit" })).toHaveAttribute("aria-checked", "true");
  });

  it("saves an edited file when the text is left, then resets it to the default", async () => {
    const save = vi
      .spyOn(api, "saveMessageFile")
      .mockImplementation(async (_l, f, body) => ({ ...f, body, revision: "r2", edited: true }));
    const reset = vi
      .spyOn(api, "resetMessageFile")
      .mockImplementation(async (_l, f) => ({ ...f, body: must(f.default_body), revision: "r3" }));
    renderTab();
    await screen.findByRole("button", { name: /Written for this listing/ });
    message(/Printing notice/);
    view("Edit");

    const text = screen.getByLabelText("Printing notice text");
    fireEvent.change(text, { target: { value: "Printing now, {buyer_first_name}!" } });
    expect(screen.getAllByText("Edited")).toHaveLength(2);
    expect(screen.getByRole("status")).toHaveTextContent("Saves when you leave the text");
    fireEvent.blur(text);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved"));
    expect(save).toHaveBeenCalledWith(
      "western-pet-portrait",
      expect.objectContaining({ ref: ref("printing-notice") }),
      "Printing now, {buyer_first_name}!",
    );

    fireEvent.click(screen.getByRole("button", { name: "Reset to default" }));
    await waitFor(() => expect(screen.queryAllByText("Edited")).toHaveLength(0));
    expect(reset).toHaveBeenCalled();
  });

  it("says a stale file write overwrote nothing, and reloads", async () => {
    vi.spyOn(api, "saveMessageFile").mockRejectedValue(
      new api.MessageFileError(
        "default-printing-notice.md changed on disk, nothing overwritten",
        true,
      ),
    );
    renderTab();
    await screen.findByRole("button", { name: /Written for this listing/ });
    message(/Printing notice/);
    view("Edit");
    const text = screen.getByLabelText("Printing notice text");
    fireEvent.change(text, { target: { value: "Mine" } });
    fireEvent.blur(text);

    expect(await screen.findByRole("alert")).toHaveTextContent("nothing overwritten");
    await waitFor(() => expect(api.getListingMessages).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLTextAreaElement>("Printing notice text").value).toBe(
        "Hi {buyer_first_name}, the printing notice.",
      ),
    );
  });

  it("previews with each placeholder's name when the listing has no samples", async () => {
    vi.spyOn(api, "getListingMessages").mockResolvedValue({
      ...structuredClone(DATA),
      samples: [],
    });
    renderTab({});

    expect(await screen.findByText(/no samples yet/)).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "Sample order" })).toBeNull();
  });

  it("shows a refused preview's reason", async () => {
    vi.spyOn(api, "previewMessage").mockRejectedValue(
      new Error("unknown placeholder {pet_colour}"),
    );
    renderTab();

    expect(await screen.findByRole("alert")).toHaveTextContent("unknown placeholder {pet_colour}");
  });
});
