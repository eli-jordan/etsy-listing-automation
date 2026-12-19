import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../api/client";
import type { CustomListing } from "../../../api/customListings";
import * as api from "../../../api/listingMessages";
import * as files from "../../../api/messageFiles";
import type { ListingBuyerMessages, MessageFile, MessageKind } from "../../../api/listingMessages";
import { must } from "../../../test/helpers";
import { onPhone } from "../../../test/touch";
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
    kinds: [],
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
    targets: ["buyer-message", kind],
    kinds: [kind],
    body: `Hi {buyer_first_name}, the ${title.toLowerCase()}.`,
    default_body: `Hi {buyer_first_name}, the ${title.toLowerCase()}.`,
    used_by_others: 5,
  }),
);
const FILES = [
  ...SEEDED,
  file({
    ref: "common-copy/buyer_messages/reminder-friendly.md",
    title: "Reminder, friendly",
    targets: ["buyer-message", "reminder"],
    kinds: ["reminder"],
    used_by_others: 2,
    body: "Nudge",
  }),
  file({
    ref: "common-copy/buyer_messages/proof-holiday.md",
    title: "Proof, holiday rush",
    targets: ["buyer-message", "proof"],
    kinds: ["proof"],
    summary: "The proof, with the Christmas cut-off date.",
    body: "Approved by 14 December, it arrives before Christmas.",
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
    reminder: { ref: "common-copy/buyer_messages/reminder-friendly.md" },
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const list = () => screen.getByRole("list", { name: "Buyer messages" });
const message = (name: RegExp) => fireEvent.click(within(list()).getByRole("button", { name }));
const view = (name: "Preview" | "Edit") =>
  fireEvent.click(
    within(screen.getByRole("radiogroup", { name: "View" })).getByRole("radio", { name }),
  );
/** The tab, once it has opened on the listing's own proof. */
async function openTab() {
  const tab = renderTab();
  await screen.findByRole("button", { name: /Written for this listing/ });
  return tab;
}

/** Selects the message named `name` and switches to Edit. */
function edit(name: RegExp) {
  message(name);
  view("Edit");
}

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
    await openTab();

    const tag = (name: RegExp) => within(within(list()).getByRole("button", { name })).getByText;
    expect(tag(/^2 Proof/)("This listing")).toBeInTheDocument();
    expect(tag(/Reminder/)("Reminder, friendly")).toBeInTheDocument();
    expect(tag(/Printing notice/)("Shop default")).toBeInTheDocument();
  });

  it("inserts a question placeholder at the caret and saves with the listing", async () => {
    const { last, flush } = await openTab();
    view("Edit");

    const text = screen.getByLabelText<HTMLTextAreaElement>("Proof text");
    text.setSelectionRange(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Badge colour" }));

    expect(text.value.startsWith("{badge_colour}Hi")).toBe(true);
    expect(last().messages?.proof?.text?.startsWith("{badge_colour}Hi")).toBe(true);
    expect(flush).toHaveBeenCalled();
  });

  it("warns that a shared file changes other listings, and copies it to this listing", async () => {
    const { last } = await openTab();
    edit(/Reminder/);

    expect(screen.getByRole("note")).toHaveTextContent("3 custom listings use Reminder, friendly.");
    fireEvent.click(screen.getByRole("button", { name: "Edit for this listing only" }));

    expect(screen.queryByRole("note")).toBeNull();
    expect(last().messages?.reminder).toEqual({ text: "Nudge" });
    expect(
      within(within(list()).getByRole("button", { name: /Reminder/ })).getByText("This listing"),
    ).toBeInTheDocument();
  });

  it("finds a common-copy file by search and uses it for this listing", async () => {
    const { last } = await openTab();
    openSource();
    fireEvent.change(screen.getByLabelText("Search common copy"), { target: { value: "holiday" } });

    const options = within(
      screen.getByRole("listbox", { name: "Message text sources" }),
    ).getAllByRole("option");
    expect(options).toHaveLength(2);
    fireEvent.click(screen.getByRole("option", { name: "Proof, holiday rush" }));

    expect(last().messages?.proof).toEqual({ ref: "common-copy/buyer_messages/proof-holiday.md" });
    expect(await screen.findByText(/arrives before Christmas/)).toBeInTheDocument();
  });

  it("offers only the files written for the message being edited", async () => {
    await openTab();
    openSource();

    const options = within(screen.getByRole("listbox", { name: "Message text sources" }))
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options.some((o) => o?.includes("Proof, holiday rush"))).toBe(true);
    expect(options.some((o) => o?.includes("Reminder"))).toBe(false);
    expect(options.some((o) => o?.includes("Revised proof"))).toBe(false);
  });

  it("goes back to the shop default from text written for this listing", async () => {
    const { last } = await openTab();
    view("Edit");
    fireEvent.click(screen.getByRole("button", { name: "Use the shop default" }));

    expect(last().messages?.proof).toBeUndefined();
    expect(
      screen.getByRole("button", { name: /common-copy\/buyer_messages\/default-proof\.md/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("Proof is the shop default");
  });

  it("makes a new common-copy file from the current text", async () => {
    const created = file({
      ref: "common-copy/buyer_messages/proof-2.md",
      title: "Proof 2",
      body: OWN_PROOF,
    });
    const create = vi.spyOn(files, "createMessageFile").mockResolvedValue(created);
    const { last } = await openTab();
    openSource();
    fireEvent.click(screen.getByRole("button", { name: "New common-copy file from this text" }));

    expect(
      await screen.findByRole("button", {
        name: /buyer_messages\/proof-2\.md/,
      }),
    ).toBeInTheDocument();
    expect(create).toHaveBeenCalledWith(
      "buyer-messages",
      "proof",
      OWN_PROOF,
      "western-pet-portrait",
    );
    expect(last().messages?.proof).toEqual({ ref: "common-copy/buyer_messages/proof-2.md" });
    expect(screen.getByRole("radio", { name: "Edit" })).toHaveAttribute("aria-checked", "true");
  });

  it("saves an edited file when the text is left", async () => {
    const save = vi
      .spyOn(files, "saveMessageFile")
      .mockImplementation(async (_family, f, body) => ({
        ...(f as MessageFile),
        body,
        revision: "r2",
      }));
    await openTab();
    edit(/Reminder/);

    const text = screen.getByLabelText("Reminder text");
    fireEvent.change(text, { target: { value: "Any thoughts, {buyer_first_name}?" } });
    expect(screen.getByRole("status")).toHaveTextContent("Saves when you leave the text");
    fireEvent.blur(text);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved"));
    expect(save).toHaveBeenCalledWith(
      "buyer-messages",
      expect.objectContaining({ ref: "common-copy/buyer_messages/reminder-friendly.md" }),
      "Any thoughts, {buyer_first_name}?",
      "western-pet-portrait",
    );
  });

  it("keeps a shop default read-only and offers to write the text for this listing", async () => {
    const save = vi.spyOn(files, "saveMessageFile");
    const { last } = await openTab();
    edit(/Printing notice/);

    const text = screen.getByLabelText<HTMLTextAreaElement>("Printing notice text");
    expect(text.readOnly).toBe(true);
    expect(screen.queryByRole("group", { name: "Insert a placeholder" })).toBeNull();
    expect(screen.getByRole("note")).toHaveTextContent(
      `Printing notice is the shop default, so it can't be edited here. Advanced users can edit ${ref("printing-notice")} in the workspace.`,
    );
    fireEvent.blur(text);
    expect(save).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Edit for this listing only" }));
    expect(last().messages?.["printing-notice"]).toEqual({
      text: "Hi {buyer_first_name}, the printing notice.",
    });
    expect(screen.getByLabelText<HTMLTextAreaElement>("Printing notice text").readOnly).toBe(false);
  });

  it("says a stale file write overwrote nothing, and reloads", async () => {
    vi.spyOn(files, "saveMessageFile").mockRejectedValue(
      new ApiError(412, "reminder-friendly.md changed on disk, nothing overwritten"),
    );
    await openTab();
    edit(/Reminder/);
    const text = screen.getByLabelText("Reminder text");
    fireEvent.change(text, { target: { value: "Mine" } });
    fireEvent.blur(text);

    expect(await screen.findByText(/nothing overwritten/)).toBeInTheDocument();
    await waitFor(() => expect(api.getListingMessages).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLTextAreaElement>("Reminder text").value).toBe("Nudge"),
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

  it("lays the list and one message out as a phone's cards, the list's rows leading on", async () => {
    onPhone();
    renderTab();

    const items = (await screen.findByRole("list", { name: "Buyer messages" })).querySelectorAll(
      "li",
    );
    expect(list()).toHaveClass("rounded-[22px]");
    expect(items).toHaveLength(KINDS.length);
    for (const item of items) expect(item.querySelector(".message-row__caret")).not.toBeNull();

    message(/^2 Proof/);
    const back = await screen.findByRole("button", { name: "All messages" });
    expect(back.parentElement).toHaveClass("rounded-[22px]");
    expect(screen.getByRole("radiogroup", { name: "Sample order" })).toHaveClass(
      "phone:overflow-x-auto",
    );

    fireEvent.click(back);
    expect(list()).toBeInTheDocument();
  });

  it("keeps the desktop's split, the list's rows without a caret", async () => {
    await openTab();

    expect(list()).not.toHaveClass("rounded-[22px]");
    expect(list().querySelector(".message-row__caret")).toBeNull();
    expect(screen.queryByRole("button", { name: "All messages" })).toBeNull();
  });
});
