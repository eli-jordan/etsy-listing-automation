import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewListing, ReviewSetupLine } from "../../api/batches";
import { refusal } from "../../test/api";
import { lookedAt, passes, picturesCome, reviewListing, setupWith } from "../../test/review";
import { allSaved, openReview, press } from "../../test/reviewPage";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => void vi.useRealTimers());

const SETUP = "/api/batches/{batch_id}/rows/{row}/setup";

const SALE = { name: "Launch sale", about: "$19.99 to $25.99", state: "open" } as const;
const OWN_TEXT = { name: "Own text", state: "open" } as const;
const OTHER_TEE = { name: "Light tee", state: "open" } as const;

const asking = (
  over: Partial<Record<ReviewSetupLine["part"], Partial<ReviewSetupLine>>>,
): ReviewListing => reviewListing("moth", { setup: setupWith(over) });

const button = (name: string) => screen.getByRole("button", { name });
const title = (name: string) => screen.queryByRole("heading", { name: `The title of ${name}` });
const question = (name: string) => screen.queryByRole("group", { name });
const line = () => within(screen.getByRole("list", { name: "Made with" }));

type Batch = Awaited<ReturnType<typeof openReview>>;
const answers = ({ server }: Batch) =>
  server.sent("PUT", "/api/batches/spring/rows/row-moth/setup").map(({ body }) => body);
const linesOf = ({ listings }: Batch) =>
  listings()[0]?.setup.map(({ name, state }) => `${name}, ${state}`);

describe("the price of a listing that isn't the batch's", () => {
  it("is asked about in the button's place, by name and price", async () => {
    await openReview([asking({ pricing: SALE }), reviewListing("rain")]);
    const asked = within(question("Which price?") as HTMLElement);
    expect(asked.getAllByRole("button").map((answer) => answer.textContent)).toEqual([
      "Use Standard tee$24.991",
      "Keep Launch sale$19.99 to $25.992",
    ]);
    expect(screen.queryByRole("button", { name: /approve and/i })).toBeNull();
  });

  it("says which is the listing's own when both cost the same", async () => {
    const own = { name: "Colour prices", about: "$24.99", state: "open" } as const;
    await openReview([asking({ pricing: own })]);
    const asked = within(question("Which price?") as HTMLElement);
    expect(asked.getAllByRole("button").map((answer) => answer.getAttribute("aria-label"))).toEqual(
      ["Use Standard tee, $24.99", "Keep Colour prices, $24.99"],
    );
    press("2");
    expect(screen.getByText("Colour prices kept")).toBeInTheDocument();
    await allSaved();
  });

  const byKey = (key: string) => () => press(key);
  const byPress = (name: string) => () => fireEvent.click(button(name));

  it.each([
    ["1", byKey("1"), "batch"],
    ["Use", byPress("Use Standard tee, $24.99"), "batch"],
    ["2", byKey("2"), "listing"],
    ["Keep", byPress("Keep Launch sale, $19.99 to $25.99"), "listing"],
  ])("is settled by %s", async (_, settle, choice) => {
    const batch = await openReview([asking({ pricing: SALE }), reviewListing("rain")]);
    settle();
    expect(button("Approve and next")).toBeInTheDocument();
    const isBatchs = choice === "batch";
    expect(
      screen.getByText(isBatchs ? "Using Standard tee" : "Launch sale kept"),
    ).toBeInTheDocument();
    await waitFor(() => expect(answers(batch)).toEqual([{ part: "pricing", choice }]));
    await waitFor(() =>
      expect(linesOf(batch)?.[2]).toBe(isBatchs ? "Standard tee, same" : "Launch sale, kept"),
    );
    expect(title("moth")).toBeInTheDocument();
  });

  it.each(["1", "2"])("is asked again after an Undo of %s", async (key) => {
    const batch = await openReview([asking({ pricing: SALE })]);
    press(key);
    await passes(500);
    fireEvent.click(button("Undo"));
    expect(question("Which price?")).toBeInTheDocument();
    await waitFor(() => expect(answers(batch)).toHaveLength(2));
    await waitFor(() => expect(linesOf(batch)?.[2]).toBe("Launch sale, open"));
    expect(
      line().getByRole("link", { name: /Launch sale, \$19.99 to \$25.99/ }),
    ).toBeInTheDocument();
  });

  it("is asked again from the setup line, for one kept on another visit too", async () => {
    const batch = await openReview([asking({ pricing: { ...SALE, state: "kept" } })]);
    expect(screen.queryByRole("group", { name: "Which price?" })).toBeNull();
    fireEvent.click(line().getByRole("button", { name: "Choose again" }));
    expect(question("Which price?")).toBeInTheDocument();
    await waitFor(() => expect(answers(batch)).toEqual([{ part: "pricing", choice: "ask" }]));
  });

  it("is asked again from the setup line once the batch's was put on it here", async () => {
    const batch = await openReview([asking({ pricing: SALE })]);
    expect(line().queryByRole("button")).toBeNull();
    press("1");
    await passes(500);
    fireEvent.click(line().getByRole("button", { name: "Choose again" }));
    expect(question("Which price?")).toBeInTheDocument();
    await waitFor(() => expect(linesOf(batch)?.[2]).toBe("Launch sale, open"));
  });

  it("isn't asked about on an approved listing, whose setup line can't ask again", async () => {
    const setup = setupWith({ pricing: SALE, description: { ...OWN_TEXT, state: "kept" } });
    await openReview([reviewListing("moth", { setup, reviewed: true })]);
    expect(question("Which price?")).toBeNull();
    expect(line().queryAllByRole("button")).toEqual([]);
    press("1");
    expect(button("Finish")).toBeInTheDocument();
  });
});

describe("a part of the setup line", () => {
  const part = (name: RegExp) => line().getByRole("link", { name });

  it("says which file it comes from, what is in it, and that the batch has the same", async () => {
    await openReview([asking({ pricing: SALE })]);
    expect(part(/^Garment/)).toHaveAccessibleDescription(
      "Heavy tee garment-profiles/heavy-tee.yaml Sizes S to 3XL The same as the batch's.",
    );
  });

  it("says what the batch has when it is another", async () => {
    const file = "pricing-plans/launch-sale.yaml";
    const facts = [
      { label: "S to XL", value: "$19.99" },
      { label: "2XL", value: "$25.99" },
    ];
    await openReview([asking({ pricing: { ...SALE, file, facts } })]);
    expect(part(/^Price/)).toHaveAccessibleDescription(
      "Launch sale pricing-plans/launch-sale.yaml S to XL $19.99 2XL $25.99 " +
        "The batch's price is Standard tee, $24.99 pricing-plans/standard-tee.yaml",
    );
  });

  it.each([
    ["description", "Own text", "It has no file of its own."],
    ["garment", "gone", "There is no such garment profile."],
  ] as const)("says so when there is no file for the %s", async (which, name, says) => {
    await openReview([asking({ [which]: { name, state: "open", file: null, facts: [] } })]);
    expect(line().getByText(says)).toBeInTheDocument();
  });

  it.each([
    [/^Garment/, "/listings/moth/variants", "#variants-garment"],
    [/^Description/, "/listings/moth/details", "#details-description-source"],
    [/^Price/, "/listings/moth/pricing", ""],
  ])("opens the editor where it is chosen: %s", async (name, page, field) => {
    const { router } = await openReview([reviewListing("moth", { reviewed: true })]);
    fireEvent.click(part(name));
    const { pathname, search, hash } = router.state.location;
    expect([pathname, search, hash]).toEqual([
      page,
      "?review=spring%2Frow-moth&image=folded-ivory",
      field,
    ]);
    await act(() => router.navigate(-1));
    expect(title("moth")).toBeInTheDocument();
  });
});

describe("a press not meant for the question", () => {
  it("chooses nothing: Enter only points at it", async () => {
    const batch = await openReview([asking({ pricing: SALE }), reviewListing("rain")]);
    const pointed = () => document.querySelectorAll("[data-pointed-at]").length;
    expect(pointed()).toBe(0);
    press("Enter");
    expect(pointed()).toBe(1);
    expect(screen.getByText("Pick a price first, with 1 or 2.")).toBeInTheDocument();
    expect(title("moth")).toBeInTheDocument();
    expect(answers(batch)).toEqual([]);
  });

  it("doesn't answer it in the first 450 ms of its listing", async () => {
    const batch = await openReview([reviewListing("rain"), asking({ pricing: SALE })]);
    press("Enter");
    picturesCome();
    await passes(200);
    fireEvent.click(button("Keep Launch sale, $19.99 to $25.99"));
    press("2");
    expect(question("Which price?")).toBeInTheDocument();
    expect(answers(batch)).toEqual([]);
    await lookedAt();
    press("2");
    expect(question("Which price?")).toBeNull();
    await allSaved();
  });

  it.each([
    ["Approve and next", {}],
    ["Next", { flags: [{ image: "folded-ivory", changed: false }] }],
  ])("doesn't press the %s that takes its place, nor Undo", async (main, over) => {
    const setup = setupWith({ pricing: SALE });
    const batch = await openReview([
      reviewListing("moth", { setup, ...over }),
      reviewListing("rain"),
    ]);
    press("2");
    fireEvent.click(button(main));
    press("Enter");
    const undo = screen.queryByRole("button", { name: "Undo" });
    if (undo) fireEvent.click(undo);
    await passes(100);
    expect(title("moth")).toBeInTheDocument();
    expect(question("Which price?")).toBeNull();
    await waitFor(() => expect(answers(batch)).toHaveLength(1));
    await passes(400);
    press("Enter");
    expect(title("rain")).toBeInTheDocument();
    await allSaved();
  });

  it("never answers two of them at once", async () => {
    const batch = await openReview([asking({ description: OWN_TEXT, pricing: SALE })]);
    expect(question("Which description?")).toBeInTheDocument();
    press("1");
    expect(question("Which price?")).toBeInTheDocument();
    press("1");
    press("1", { repeat: true });
    await passes(100);
    expect(answers(batch)).toEqual([{ part: "description", choice: "batch" }]);
    await passes(400);
    press("2");
    await waitFor(() =>
      expect(linesOf(batch)?.slice(1)).toEqual(["Everyday tee, same", "Launch sale, kept"]),
    );
  });
});

describe("another garment", () => {
  it("is kept, or changed in the full editor", async () => {
    const batch = await openReview([
      asking({ garment: OTHER_TEE, pricing: { ...SALE, offer_batch: false } }),
    ]);
    const asked = within(question("Which garment?") as HTMLElement);
    expect(asked.getByRole("link", { name: "Full editor" })).toHaveAttribute(
      "href",
      "/listings/moth?review=spring%2Frow-moth&image=folded-ivory",
    );
    press("1");
    await passes(500);
    // While the garment differs, the batch's price can't be put on it.
    const price = within(question("Which price?") as HTMLElement);
    expect(price.getAllByRole("button")).toHaveLength(1);
    expect(price.getByRole("link", { name: "Full editor" })).toBeInTheDocument();
    await waitFor(() => expect(answers(batch)).toEqual([{ part: "garment", choice: "listing" }]));
  });

  it("opens the full editor by 2", async () => {
    await openReview([asking({ garment: OTHER_TEE })]);
    press("2");
    expect(await screen.findByText("the editor")).toBeInTheDocument();
  });
});

describe("an answer the server refuses", () => {
  it("is put back with the reason, and the question stands again", async () => {
    const batch = await openReview([asking({ pricing: SALE }), reviewListing("rain")]);
    batch.server.on("PUT", SETUP, () => refusal(422, "etsy: Value error, etsy.title is too long"));
    press("1");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Not changed. The title is too long.",
    );
    expect(question("Which price?")).toBeInTheDocument();
  });

  it("takes the approval that went by it along", async () => {
    const batch = await openReview([asking({ pricing: SALE }), reviewListing("rain")]);
    const held: ((response: Response) => void)[] = [];
    batch.server.on("PUT", SETUP, () => new Promise<Response>((done) => held.push(done)));
    press("1");
    await passes(500);
    press("Enter");
    expect(title("rain")).toBeInTheDocument();
    await act(async () => held[0]?.(refusal(409, "It was deleted.")));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Moth wasn't approved. It was deleted.",
    );
    expect(batch.listings()[0]?.reviewed).toBe(false);
    expect(batch.server.sent("PUT", "/api/batches/spring/rows/row-moth/reviewed")).toEqual([]);
  });
});

it("still offers to take the last approval back while the next listing asks", async () => {
  const batch = await openReview([reviewListing("rain"), asking({ pricing: SALE })]);
  press("Enter");
  expect(question("Which price?")).toBeInTheDocument();
  expect(screen.getByText("Rain approved")).toBeInTheDocument();
  fireEvent.click(button("Undo"));
  expect(title("rain")).toBeInTheDocument();
  await waitFor(() => expect(batch.listings()[0]?.reviewed).toBe(false));
});
