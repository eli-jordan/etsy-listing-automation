import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refusal } from "../../test/api";
import { passes, review, reviewListing } from "../../test/review";
import { allSaved, openReview, press } from "../../test/reviewPage";
import { queryClient } from "../../shell/query";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => void vi.useRealTimers());

const WORDS = "/api/batches/{batch_id}/rows/{row}/words";
const LONG = "x".repeat(141);
const NO_TITLE = {
  title: "",
  blocked: [{ part: "title" as const, where: "Details", message: "Write a title." }],
};

const four = () => ["moth", "rain", "lake", "fern"].map((name) => reviewListing(name));

type Batch = Awaited<ReturnType<typeof openReview>>;
const field = (name: string) => screen.getByRole<HTMLTextAreaElement>("textbox", { name });
const main = (name: string) => screen.getByRole("button", { name });
const heading = (name: string) => screen.queryByRole("heading", { level: 2, name });
const isOn = (name: string) =>
  expect(screen.getByRole("navigation").querySelector("[aria-current]")).toHaveAccessibleName(
    new RegExp(`^${name}`, "i"),
  );
const sent = ({ server }: Batch, row = "row-moth") =>
  server.sent("PUT", `/api/batches/spring/rows/${row}/words`).map(({ body }) => body);
const approvals = ({ server }: Batch) =>
  server.sent("PUT", "/api/batches/spring/rows/row-moth/reviewed").length;

const open = (name: string) => act(() => field(name).focus());
function type(name: string, value: string) {
  open(name);
  fireEvent.change(field(name), { target: { value } });
}
const key = (name: string, pressed: string, init = {}) =>
  fireEvent.keyDown(field(name), { key: pressed, ...init });
const leaveField = (name: string) => act(() => field(name).blur());

/** Holds every save of words until `take` or `refuse`. */
function holdSaves({ server }: Batch) {
  const held: { row: string; done: (answer: unknown) => void }[] = [];
  server.on(
    "PUT",
    WORDS,
    ({ params }) => new Promise((done) => held.push({ row: params["row"] ?? "", done })),
  );
  const next = async (answer: unknown) => {
    await waitFor(() => expect(held).not.toHaveLength(0));
    await act(async () => held.shift()?.done(answer));
  };
  return {
    take: (over = {}) => next(reviewListing("moth", over)),
    refuse: (why = "It was deleted.", status = 422) => next(refusal(status, why)),
  };
}

const closesFreely = () => {
  const closing = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(closing);
  return !closing.defaultPrevented;
};

describe("a title and a lead being read", () => {
  it("are fields that hold what the page says, and pressing one only opens it", async () => {
    const batch = await openReview(four());
    expect(field("Title")).toHaveValue("The title of moth");
    expect(field("Lead")).toHaveValue("The lead of moth");
    open("Title");
    expect(screen.getByText("Enter saves, Esc cancels")).toBeInTheDocument();
    expect(screen.getByText("17").parentElement).toHaveTextContent("17 of 140");
    leaveField("Title");
    expect(screen.queryByText("Enter saves, Esc cancels")).toBeNull();
    expect(sent(batch)).toEqual([]);
  });
});

describe("a field with other words in it", () => {
  const byEnter = (name: string) => key(name, "Enter");

  it.each([
    ["Enter", "Title", "title", byEnter],
    ["Enter", "Lead", "lead", byEnter],
    ["leaving it", "Title", "title", leaveField],
    ["leaving it", "Lead", "lead", leaveField],
  ])("is saved by %s: the %s", async (_, name, part, save) => {
    const batch = await openReview(four());
    const { take } = holdSaves(batch);
    type(name, "  Better words ");
    save(name);
    // Before the answer.
    expect(screen.getAllByText("Better words")).toHaveLength(2);
    expect(field(name)).not.toHaveFocus();
    expect(screen.queryByTitle("Saved")).toBeNull();
    await take({ [part]: "Better words" });
    expect(sent(batch)).toEqual([{ [part]: "Better words" }]);
    expect(screen.getByTitle("Saved")).toBeInTheDocument();
    isOn("moth");
  });

  it("is put back by Esc", async () => {
    const batch = await openReview(four());
    type("Title", "Something else");
    key("Title", "Escape");
    expect(field("Title")).toHaveValue("The title of moth");
    expect(field("Title")).not.toHaveFocus();
    await passes(100);
    expect(sent(batch)).toEqual([]);
  });

  it.each(["", "   ", "The title of moth "])("isn't saved as %j", async (value) => {
    const batch = await openReview(four());
    type("Title", value);
    key("Title", "Enter");
    expect(heading("The title of moth")).toBeInTheDocument();
    await passes(100);
    expect(sent(batch)).toEqual([]);
  });

  it("has a space for each line break that is pasted, and keeps the cursor after it", async () => {
    await openReview(four());
    open("Title");
    const title = field("Title");
    const pasted = { value: "One\n\ntwo three", selectionStart: 5, selectionEnd: 5 };
    fireEvent.change(title, { target: pasted });
    expect(title).toHaveValue("One two three");
    expect(title.selectionStart).toBe(4);
  });

  it("leaves Enter to a word that is being put together", async () => {
    const batch = await openReview(four());
    type("Title", "Better");
    key("Title", "Enter", { isComposing: true });
    expect(field("Title")).toHaveFocus();
    expect(sent(batch)).toEqual([]);
  });

  it("takes the page's keys as letters", async () => {
    const batch = await openReview(four());
    type("Title", "Better");
    for (const letter of ["j", "k", "f", "z", "1", " ", "?"]) key("Title", letter);
    isOn("moth");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sent(batch)).toEqual([]);
  });

  it("isn't changed by a read that has other words", async () => {
    const batch = await openReview(four());
    type("Title", "Half a thou");
    field("Title").setSelectionRange(4, 4);
    batch.change("row-moth", (now) => ({ ...now, title: "From elsewhere", lead: "New lead" }));
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(field("Lead")).toHaveValue("New lead"));
    expect(field("Title")).toHaveValue("Half a thou");
    expect(field("Title").selectionStart).toBe(4);
    key("Title", "Escape");
    expect(field("Title")).toHaveValue("From elsewhere");
  });

  it("is saved before the page closes, which asks until it is", async () => {
    const batch = await openReview(four());
    const { take } = holdSaves(batch);
    open("Title");
    expect(closesFreely()).toBe(true);
    type("Title", "Better");
    expect(closesFreely()).toBe(false);
    key("Title", "Enter");
    expect(closesFreely()).toBe(false);
    await take({ title: "Better" });
    expect(closesFreely()).toBe(true);
  });
});

describe("a title over Etsy's length", () => {
  it("keeps the cursor on Enter, and the review on the listing", async () => {
    const batch = await openReview(four());
    type("Title", LONG);
    expect(screen.getByText("141").parentElement).toHaveTextContent("141 of 140");
    key("Title", "Enter");
    expect(field("Title")).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Etsy allows 140 characters in a title.");
    leaveField("Title");
    expect(field("Title")).toHaveValue(LONG);
    press("j");
    isOn("moth");
    fireEvent.click(main("Shorten the title first"));
    expect(field("Title")).toHaveFocus();
    expect(sent(batch)).toEqual([]);
    type("Title", LONG.slice(1));
    expect(screen.queryByRole("alert")).toBeNull();
    key("Title", "Enter");
    await waitFor(() => expect(sent(batch)).toEqual([{ title: LONG.slice(1) }]));
    await allSaved();
  });
});

describe("going on with words the server doesn't have yet", () => {
  it("waits for them, and lands as many listings on as were asked for", async () => {
    const batch = await openReview(four());
    const { take } = holdSaves(batch);
    type("Title", "Better");
    key("Title", "Enter");
    for (const letter of ["j", "j", "k", "j", "j"]) press(letter);
    isOn("moth");
    await take({ title: "Better" });
    isOn("fern");
  });

  it("says so once it takes long, and presses nothing meanwhile", async () => {
    const batch = await openReview(four());
    const { take } = holdSaves(batch);
    type("Lead", "Better");
    key("Lead", "Enter");
    await passes(500);
    press("Enter");
    expect(main("Approve and next")).toBeInTheDocument();
    await passes(500);
    press("Enter");
    expect(main("Saving")).toBeInTheDocument();
    expect(approvals(batch)).toBe(0);
    await take({ lead: "Better" });
    isOn("rain");
    await waitFor(() => expect(approvals(batch)).toBe(1));
    await allSaved();
  });

  it.each([
    ["Approve and next", () => main("Approve and next"), "rain"],
    ["a listing on the strip", () => main("Fern"), "fern"],
  ])("takes one press on %s with the field open", async (_, target, next) => {
    const batch = await openReview(four());
    type("Title", "Better");
    // As a browser does: the button never gets the focus, and the field loses it first.
    fireEvent.mouseDown(target());
    fireEvent.click(target());
    await waitFor(() => isOn(next));
    expect(sent(batch)).toEqual([{ title: "Better" }]);
    await allSaved();
    expect(batch.listings()[0]?.reviewed).toBe(next === "rain");
  });

  it("stays when they are refused, with nothing approved", async () => {
    const batch = await openReview(four());
    const { refuse } = holdSaves(batch);
    type("Title", "Better");
    fireEvent.mouseDown(main("Approve and next"));
    fireEvent.click(main("Approve and next"));
    await refuse("etsy: Value error, etsy.title has a word Etsy refuses");
    isOn("moth");
    expect(field("Title")).toHaveValue("Better");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Not saved. The title has a word Etsy refuses.",
    );
    expect(approvals(batch)).toBe(0);
  });

  it("stays when the seller opens a field meanwhile", async () => {
    const batch = await openReview(four());
    const { take } = holdSaves(batch);
    type("Title", "Better");
    key("Title", "Enter");
    press("j");
    open("Lead");
    await take({ title: "Better" });
    isOn("moth");
    expect(field("Lead")).toHaveFocus();
  });

  it("doesn't approve by a second Enter", async () => {
    const batch = await openReview(four());
    type("Title", "Better");
    key("Title", "Enter");
    press("Enter");
    await allSaved();
    await passes(100);
    isOn("moth");
    expect(approvals(batch)).toBe(0);
  });
});

describe("words the server refused", () => {
  async function refused() {
    const batch = await openReview(four());
    const saves = holdSaves(batch);
    type("Title", "Better");
    key("Title", "Enter");
    await saves.refuse();
    return { batch, ...saves };
  }

  it("stay in the field with the reason, and are tried again by going on", async () => {
    const { batch, take, refuse } = await refused();
    expect(field("Title")).toHaveValue("Better");
    expect(screen.getByRole("alert")).toHaveTextContent("Not saved. It was deleted.");
    expect(closesFreely()).toBe(false);
    press("j");
    await refuse("Still not.");
    isOn("moth");
    expect(screen.getByRole("alert")).toHaveTextContent("Not saved. Still not.");
    press("j");
    await take({ title: "Better" });
    isOn("rain");
    expect(sent(batch)).toHaveLength(3);
  });

  it("are given up by a press, and then nothing holds the review", async () => {
    await refused();
    fireEvent.click(main("Put it back"));
    expect(heading("The title of moth")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    press("j");
    isOn("rain");
  });

  it("come back by Esc after they were typed over, and go by the next", async () => {
    await refused();
    type("Title", "Better still");
    expect(screen.queryByRole("alert")).toBeNull();
    key("Title", "Escape");
    expect(field("Title")).toHaveValue("Better");
    expect(field("Title")).toHaveFocus();
    key("Title", "Escape");
    expect(field("Title")).toHaveValue("The title of moth");
  });

  it("don't take the place of what was typed since", async () => {
    const batch = await openReview(four());
    const { take, refuse } = holdSaves(batch);
    type("Title", "Better");
    key("Title", "Enter");
    type("Title", "Better still");
    await refuse();
    expect(field("Title")).toHaveValue("Better still");
    key("Title", "Escape");
    expect(field("Title")).toHaveValue("Better");
    type("Title", "Best");
    key("Title", "Enter");
    await take({ title: "Best" });
    expect(sent(batch)).toEqual([{ title: "Better" }, { title: "Best" }]);
  });

  it("are saved with the other field, when that is what they waited for", async () => {
    const { batch, take } = await refused();
    type("Lead", "New lead");
    key("Lead", "Enter");
    await take({ title: "Better", lead: "New lead" });
    expect(sent(batch).at(-1)).toEqual({ title: "Better", lead: "New lead" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("say so without a connection too", async () => {
    const batch = await openReview(four());
    batch.server.on("PUT", WORDS, () => {
      throw new TypeError("Failed to fetch");
    });
    type("Lead", "Better");
    leaveField("Lead");
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Not saved\. .+/);
    expect(field("Lead")).toHaveValue("Better");
  });

  it("stay on screen with a listing that was deleted, until they are given up", async () => {
    const batch = await openReview(four(), "rain");
    type("Title", "Better");
    batch.server
      .on("GET", "/api/batches/{batch_id}/review", () =>
        review(batch.listings().filter(({ name }) => name !== "rain")),
      )
      .on("PUT", WORDS, () => refusal(404, "It was deleted."));
    await act(() => queryClient.invalidateQueries());
    await passes(100);
    expect(field("Title")).toHaveValue("Better");
    isOn("rain");
    key("Title", "Enter");
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved. It was deleted.");
    press("j");
    await screen.findByRole("alert");
    isOn("rain");
    fireEvent.click(main("Put it back"));
    await waitFor(() => isOn("lake"));
  });
});

describe("leaving the review with words the server doesn't have", () => {
  const away = (batch: Batch) => act(() => batch.router.navigate("/batches/spring"));
  const asks = () => screen.queryByRole("dialog", { name: "Leave without saving?" });

  it("saves them and goes", async () => {
    const batch = await openReview(four());
    const { take } = holdSaves(batch);
    type("Title", "Better");
    await away(batch);
    isOn("moth");
    expect(asks()).toBeNull();
    await take({ title: "Better" });
    expect(await screen.findByText("the batch page")).toBeInTheDocument();
  });

  it("asks when they can't be saved, and stays or goes", async () => {
    const batch = await openReview(four());
    const { refuse } = holdSaves(batch);
    type("Title", "Better");
    await away(batch);
    await refuse();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(asks()).toBeNull();
    expect(field("Title")).toHaveValue("Better");
    await away(batch);
    await refuse();
    fireEvent.click(await screen.findByRole("button", { name: "Leave" }));
    expect(await screen.findByText("the batch page")).toBeInTheDocument();
  });

  it("asks when the save takes long", async () => {
    const batch = await openReview(four());
    const { take } = holdSaves(batch);
    type("Title", "Better");
    await away(batch);
    await passes(2_100);
    expect(asks()).toBeInTheDocument();
    await take({ title: "Better" });
    expect(await screen.findByText("the batch page")).toBeInTheDocument();
  });
});

describe("a listing without a title or a lead", () => {
  const NO_LEAD = {
    lead: "",
    blocked: [{ part: "lead" as const, where: "Details", message: "Write the lead." }],
  };

  it.each([
    ["Title", "Write a title first", NO_TITLE],
    ["Lead", "Write the lead first", NO_LEAD],
  ])("is written and approved without leaving it: the %s", async (name, button, over) => {
    const batch = await openReview([reviewListing("moth", over), reviewListing("rain")]);
    press("Enter");
    expect(field(name)).toHaveFocus();
    leaveField(name);
    fireEvent.click(main(button));
    type(name, "Written here");
    key(name, "Enter");
    await allSaved();
    await passes(500);
    press("Enter");
    isOn("rain");
    await waitFor(() => expect(batch.listings()[0]?.reviewed).toBe(true));
  });

  it("can be skipped for now", async () => {
    const batch = await openReview([reviewListing("moth", NO_TITLE), reviewListing("rain")]);
    fireEvent.click(main("Skip for now"));
    isOn("rain");
    expect(approvals(batch)).toBe(0);
  });
});

it("opens a listing with a field ready to write in, when the address says so", async () => {
  await openReview([reviewListing("moth", NO_TITLE)], "moth?write=title");
  expect(field("Title")).toHaveFocus();
});
