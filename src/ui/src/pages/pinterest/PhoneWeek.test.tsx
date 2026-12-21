import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { components } from "../../api/schema";
import { deferred, must } from "../../test/helpers";
import {
  pinWeek,
  reviewPin,
  serveWeek,
  sevenPins,
  slotAt,
  videoPin,
  WEEK_ID,
} from "../../test/pinterest";
import { renderAt } from "../../test/router";
import { drag, onPhone, swipeCardOpen } from "../../test/touch";
import { PinterestPage } from "./PinterestPage";

/** The week on a phone (interactions, *The week on a phone*): a list like the listing editor's
 * phone images list, and each pin's own page over it. */

type ReviewPin = components["schemas"]["ReviewPin"];

function renderPhone(path = "/pinterest") {
  return renderAt(path, {
    "/pinterest": <PinterestPage />,
    "/pinterest/pin/:id": <PinterestPage />,
    "/pinterest/fill/:slot": <PinterestPage />,
  });
}

/** The fake server answering a PATCH with the pin it changed, from the pins it holds. */
function answerEdits(server: ReturnType<typeof serveWeek>, pins: ReviewPin[]) {
  server.on("PATCH", "/api/pinterest/pins/{pin}", ({ params, body }) => {
    const pin = must(pins.find((p) => p.id === params.pin));
    const changed = { ...pin, ...(body as object) };
    return (body as { status?: string }).status === "removed"
      ? { ...changed, slot_at: null, locked: true }
      : changed;
  });
}

const list = () => screen.getByRole("list", { name: "The week's pins" });
const rows = () => within(list()).getAllByRole("listitem");
const row = (index: number) => must(rows()[index]);
const page = () => screen.getByRole("dialog", { name: /^\w{3} \w{3} \d+ · \d+ of \d+$/ });

/** A slot's card: what a drag moves, without the slot's day and time. */
const card = (index: number) => must(row(index).querySelector<HTMLElement>(".pl-row"));
const dates = () => rows().map((r) => r.firstChild?.textContent);

/** Cards 90px tall, 10px apart, from the top of the page. */
function layRowsOut() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const slot = this.classList.contains("pl-row") ? this.parentElement : null;
    const index = slot ? [...(slot.parentElement?.children ?? [])].indexOf(slot) : 0;
    const top = index * 100;
    return {
      top,
      bottom: top + 90,
      height: 90,
      left: 0,
      right: 390,
      width: 390,
      x: 0,
      y: top,
    } as DOMRect;
  });
}

beforeEach(() => onPhone());

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the week's list on a phone", () => {
  it("shows a row per slot with its day and time over a card of picture, title and chips", async () => {
    serveWeek(pinWeek(sevenPins().filter((p) => p.id !== "p3")));
    renderPhone();

    await screen.findByRole("list", { name: "The week's pins" });
    expect(rows()).toHaveLength(7);
    expect(dates()).toEqual([
      "Mon Dec 28 · 8 pm",
      "Tue Dec 29 · 8 pm",
      "Wed Dec 30 · 8 pm",
      "Thu Dec 31 · 8 pm",
      "Fri Jan 1 · 8 pm",
      "Sat Jan 2 · 8 pm",
      "Sun Jan 3 · 8 pm",
    ]);
    const monday = within(row(0)).getByRole("button", {
      name: "Open Mon Dec 28 · 8 pm: Pin title 1",
    });
    expect(within(monday).getByText("Pin title 1")).toBeInTheDocument();
    expect(within(monday).getByRole("img", { name: "listing-1 pin" })).toBeInTheDocument();
    // The day and time stay in the slot, outside the card a drag moves.
    expect(card(0)).toContainElement(within(row(0)).getByTitle("Drag to another day"));
    expect(card(0)).not.toContainElement(within(row(0)).getByText("Mon Dec 28 · 8 pm"));
    expect(
      within(row(2)).getByRole("button", { name: "Wed Dec 30: no pin, tap to fill" }),
    ).toHaveTextContent("No pin");
    expect(row(2)).toHaveTextContent("Tap to fill");
    expect(within(row(2)).getByText("Wed Dec 30 · 8 pm")).toBeInTheDocument();
  });

  it("shows the desktop row's chips on each card", async () => {
    const pins = sevenPins().map((p) => {
      if (p.id === "p2")
        return videoPin({
          ...p,
          pattern: "video",
          status: "approved",
          reasons: { seasonal: [], units_sold: 4 },
        });
      if (p.id === "p3")
        return { ...p, pattern: "model" as const, media: { render: "pending" as const } };
      if (p.id === "p4") return { ...p, board: "Programmer Shirts", new_board: true };
      return p;
    });
    serveWeek(pinWeek(pins));
    renderPhone();
    await screen.findByRole("list", { name: "The week's pins" });

    const chips = (index: number) =>
      [...card(index).querySelectorAll(".pad-chips > *")].map((chip) => chip.textContent);
    // A pin waiting for review has no status chip, as on the desktop.
    expect(chips(0)).toEqual(["Seasonal · New Years Eve", "App-made"]);
    expect(chips(1)).toEqual(["Approved", "Best seller", "App-made video"]);
    expect(chips(2)).toEqual(["Rendering…", "Seasonal · New Years Eve", "AI scene"]);
    // A board the agent proposed, which the first post would create.
    expect(chips(3)).toContain("New board · Programmer Shirts");
  });

  it("gives the pins the slots in order after a handle drag", async () => {
    const pins = sevenPins();
    const server = serveWeek(pinWeek(pins));
    // Each move swaps the dragged pin with its neighbour, as the server does, once let go.
    const at = new Map(pins.map((p) => [p.id, p.slot_at]));
    const held = deferred<null>();
    server.on("POST", "/api/pinterest/pins/{pin}/move", async ({ params, body }) => {
      await held.promise;
      const target = slotAt((body as { slot: number }).slot);
      const from = at.get(params.pin ?? "") ?? null;
      for (const [id, when] of at) if (when === target) at.set(id, from);
      at.set(params.pin ?? "", target);
      return pinWeek(pins.map((p) => ({ ...p, slot_at: at.get(p.id) ?? null })));
    });
    renderPhone();
    await screen.findByRole("list", { name: "The week's pins" });
    vi.useFakeTimers();
    layRowsOut();

    // Monday's pin (centre 45) dragged below Wednesday's centre (245).
    act(() => drag(within(row(0)).getByTitle("Drag to another day"), [20, 45], [20, 260]));
    // The row settles in 160ms, then the list shows the new order before the server answers.
    await act(async () => {
      vi.advanceTimersByTime(200);
      await Promise.resolve();
    });
    vi.useRealTimers();

    const titles = () =>
      rows().map((r) =>
        within(r)
          .getByRole("button", { name: /^Open / })
          .getAttribute("aria-label"),
      );
    expect(titles().slice(0, 3)).toEqual([
      "Open Mon Dec 28 · 8 pm: Pin title 2",
      "Open Tue Dec 29 · 8 pm: Pin title 3",
      "Open Wed Dec 30 · 8 pm: Pin title 1",
    ]);
    // The days stayed in their slots; Monday's card now sits under Wednesday.
    expect(dates().slice(0, 3)).toEqual([
      "Mon Dec 28 · 8 pm",
      "Tue Dec 29 · 8 pm",
      "Wed Dec 30 · 8 pm",
    ]);
    expect(within(card(2)).getByText("Pin title 1")).toBeInTheDocument();
    held.resolve(null);
    await waitFor(() =>
      expect(server.sent("POST", "/api/pinterest/pins/p1/move").map((t) => t.body)).toEqual([
        { slot: 2 },
        { slot: 3 },
      ]),
    );
    await waitFor(() => expect(titles()[2]).toBe("Open Wed Dec 30 · 8 pm: Pin title 1"));
  });

  it("locks a pin gone to Pinterest: no handle, and a drop that would move it is refused", async () => {
    const pins = sevenPins().map((p) =>
      p.id === "p2" ? { ...p, status: "scheduled" as const, locked: true } : p,
    );
    const server = serveWeek(pinWeek(pins));
    renderPhone();
    await screen.findByRole("list", { name: "The week's pins" });
    expect(within(row(1)).queryByTitle("Drag to another day")).toBeNull();
    expect(within(row(1)).getByTitle("Gone to Pinterest: it keeps its day")).toBeInTheDocument();
    expect(within(row(1)).queryByRole("button", { name: /^Remove/ })).toBeNull();

    vi.useFakeTimers();
    layRowsOut();
    // Monday's pin dropped on Wednesday would push Tuesday's scheduled pin to Monday.
    act(() => drag(within(row(0)).getByTitle("Drag to another day"), [20, 45], [20, 260]));
    act(() => vi.advanceTimersByTime(500));
    vi.useRealTimers();
    expect(server.sent("POST", "/api/pinterest/pins/p1/move")).toHaveLength(0);
  });

  it("removes a pin swiped left, leaving an empty row that opens Fill", async () => {
    const pins = sevenPins();
    const server = serveWeek(pinWeek(pins));
    answerEdits(server, pins);
    server.on("GET", "/api/pinterest/listings", () => []);
    renderPhone();
    await screen.findByRole("list", { name: "The week's pins" });

    swipeCardOpen(row(1));
    fireEvent.click(
      within(row(1)).getByRole("button", { name: "Remove Pin title 2 from the week" }),
    );

    await waitFor(() =>
      expect(server.sent("PATCH", "/api/pinterest/pins/p2")[0]?.body).toEqual({
        status: "removed",
      }),
    );
    const empty = await within(row(1)).findByRole("button", {
      name: "Tue Dec 29: no pin, tap to fill",
    });
    fireEvent.click(empty);
    expect(await screen.findByRole("dialog", { name: "Fill Tuesday, Dec 29" })).toBeInTheDocument();
  });

  it("approves every ready pin with Approve all under the list", async () => {
    const pins = sevenPins().map((p) =>
      p.id === "p3" ? { ...p, media: { render: "pending" as const } } : p,
    );
    const server = serveWeek(pinWeek(pins));
    server.on("POST", "/api/pinterest/weeks/{week}/approve-all", () =>
      pinWeek(pins.map((p) => (p.id === "p3" ? p : { ...p, status: "approved" as const }))),
    );
    renderPhone();

    const all = await screen.findByRole("button", { name: "Approve all 6" });
    expect(list().compareDocumentPosition(all) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(all);

    await waitFor(() =>
      expect(server.sent("POST", `/api/pinterest/weeks/${WEEK_ID}/approve-all`)).toHaveLength(1),
    );
    expect(await screen.findByText(/6 of 7 approved/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Approve all/ })).toBeNull();
  });
});

describe("a pin's page on a phone", () => {
  it("opens from a tap on its row, counting the pin among the week's", async () => {
    serveWeek(pinWeek(sevenPins()));
    renderPhone();

    fireEvent.click(await screen.findByRole("button", { name: /^Open Wed Dec 30/ }));

    expect(await screen.findByRole("dialog", { name: "Wed Dec 30 · 3 of 7" })).toBeInTheDocument();
    expect(within(page()).getByText(/^Plain mockup · App-made/)).toBeInTheDocument();
    expect(within(page()).getByText("Why this pin")).toBeInTheDocument();
    expect(within(page()).getByRole("link", { name: "Listing title 3" })).toHaveAttribute(
      "href",
      "/listings/listing-3",
    );
    fireEvent.click(within(page()).getByRole("button", { name: "Back to The week" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("plays a slideshow inline with a button that pauses it", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    serveWeek(pinWeek([videoPin({ id: "p1" }), ...sevenPins().slice(1)]));
    renderPhone("/pinterest/pin/p1");

    await screen.findByRole("dialog", { name: "Mon Dec 28 · 1 of 7" });
    const clip = must(page().querySelector("video"));
    expect(clip).toHaveAttribute("src", "/api/pinterest/pins/p1/media?v=1");
    expect(clip.muted).toBe(true);
    Object.defineProperty(clip, "paused", { value: false, configurable: true });
    fireEvent.click(within(page()).getByRole("button", { name: "Pause video" }));
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it("swipes the picture to the next or previous pin without deciding", async () => {
    onPhone({ reducedMotion: true });
    const server = serveWeek(pinWeek(sevenPins()));
    renderPhone("/pinterest/pin/p2");
    await screen.findByRole("dialog", { name: "Tue Dec 29 · 2 of 7" });

    const picture = () =>
      must(within(page()).getByRole("img", { name: /pin$/ }).closest(".pd-pic"));
    act(() => drag(picture(), [300, 200], [60, 200]));
    expect(await screen.findByRole("dialog", { name: "Wed Dec 30 · 3 of 7" })).toBeInTheDocument();
    act(() => drag(picture(), [60, 200], [300, 200]));
    act(() => drag(picture(), [60, 200], [300, 200]));
    expect(await screen.findByRole("dialog", { name: "Mon Dec 28 · 1 of 7" })).toBeInTheDocument();

    expect(server.taken.filter((t) => t.method !== "GET")).toHaveLength(0);
  });

  it("approves and moves on to the next pin to review, then back to the list after the last", async () => {
    // Only Monday and Wednesday wait for review.
    const waiting = sevenPins().map((p) =>
      p.id === "p1" || p.id === "p3" ? p : { ...p, status: "approved" as const },
    );
    const server = serveWeek(pinWeek(waiting));
    answerEdits(server, waiting);
    renderPhone();

    fireEvent.click(await screen.findByRole("button", { name: /^Open Wed Dec 30/ }));
    await screen.findByRole("dialog", { name: "Wed Dec 30 · 3 of 7" });
    fireEvent.click(within(page()).getByRole("button", { name: "Approve" }));

    // On past the week's end to the first pin still waiting.
    expect(await screen.findByRole("dialog", { name: "Mon Dec 28 · 1 of 7" })).toBeInTheDocument();
    expect(server.sent("PATCH", "/api/pinterest/pins/p3")[0]?.body).toEqual({
      status: "approved",
    });

    fireEvent.click(within(page()).getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(server.sent("PATCH", "/api/pinterest/pins/p1")[0]?.body).toEqual({
      status: "skipped",
    });
    expect(screen.getByRole("list", { name: "The week's pins" })).toBeInTheDocument();
  });

  it("can't approve a pin whose picture failed to render", async () => {
    const pins = sevenPins().map((p) =>
      p.id === "p1" ? { ...p, media: { render: "failed" as const } } : p,
    );
    serveWeek(pinWeek(pins));
    renderPhone("/pinterest/pin/p1");

    await screen.findByRole("dialog", { name: "Mon Dec 28 · 1 of 7" });
    expect(within(page()).getByRole("button", { name: "Approve" })).toBeDisabled();
    expect(
      within(page()).getByRole("img", { name: "The image didn't render" }),
    ).toBeInTheDocument();
  });

  it("offers no decision and no ⋯ on a pin gone to Pinterest", async () => {
    const pins = sevenPins().map((p) =>
      p.id === "p1" ? { ...p, status: "scheduled" as const, locked: true } : p,
    );
    serveWeek(pinWeek(pins));
    renderPhone("/pinterest/pin/p1");

    await screen.findByRole("dialog", { name: "Mon Dec 28 · 1 of 7" });
    expect(within(page()).queryByRole("button", { name: "Approve" })).toBeNull();
    expect(within(page()).queryByRole("button", { name: "More actions" })).toBeNull();
  });
});

describe("a pin page's ⋯ on a phone", () => {
  async function openMenu(path = "/pinterest/pin/p1") {
    renderPhone(path);
    await screen.findByRole("dialog", { name: "Mon Dec 28 · 1 of 7" });
    fireEvent.click(within(page()).getByRole("button", { name: "More actions" }));
    return within(await screen.findByRole("dialog", { name: "Listing title 1" }));
  }

  it("changes the image from a sheet of the listing's mockups", async () => {
    const pins = sevenPins();
    const server = serveWeek(pinWeek(pins));
    server.on("POST", "/api/pinterest/pins/{pin}/image", () =>
      reviewPin({ id: "p1", media: { render: "pending" } }),
    );
    const menu = await openMenu();
    fireEvent.click(menu.getByRole("button", { name: "Change image" }));

    const sheet = within(await screen.findByRole("dialog", { name: "Change image" }));
    fireEvent.click(await sheet.findByRole("button", { name: "Mockup 2" }));

    await waitFor(() =>
      expect(server.sent("POST", "/api/pinterest/pins/p1/image")[0]?.body).toEqual({
        pattern: "mockup",
        mockup: "listings/a/mockups/2.jpg",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Change image" })).toBeNull());
    expect(await within(page()).findByRole("status")).toHaveTextContent("Rendering…");
  });

  it("asks for an AI flat lay through Edit prompt in the Change image sheet", async () => {
    const server = serveWeek(pinWeek(sevenPins()));
    server.on("POST", "/api/pinterest/pins/{pin}/remake", () =>
      reviewPin({
        id: "p1",
        remaking: { pattern: "flatlay", prompt: "", sent_at: "2026-12-26T10:00:00Z" },
      }),
    );
    const menu = await openMenu();
    fireEvent.click(menu.getByRole("button", { name: "Change image" }));

    const sheet = within(await screen.findByRole("dialog", { name: "Change image" }));
    fireEvent.click(await sheet.findByRole("button", { name: /AI flat lay/ }));
    fireEvent.change(sheet.getByLabelText("Props"), { target: { value: "a pine cone" } });
    fireEvent.click(sheet.getByRole("button", { name: "Make it" }));

    await waitFor(() =>
      expect(server.sent("POST", "/api/pinterest/pins/p1/remake")[0]?.body).toEqual({
        pattern: "flatlay",
        prompt: { setting: "", person: "", props: "a pine cone", mood: "" },
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Change image" })).toBeNull());
    expect(await within(page()).findByRole("status")).toHaveTextContent("Remaking…");
    expect(within(page()).getByRole("button", { name: "Approve" })).toBeDisabled();
  });

  it("edits the text in a sheet, with its counters", async () => {
    const pins = sevenPins();
    const server = serveWeek(pinWeek(pins));
    answerEdits(server, pins);
    const menu = await openMenu();
    fireEvent.click(menu.getByRole("button", { name: "Edit text" }));

    const sheet = within(await screen.findByRole("dialog", { name: "Edit text" }));
    fireEvent.change(sheet.getByLabelText("Title"), { target: { value: "Midnight Kiss" } });
    expect(sheet.getByText("13 / 100")).toBeInTheDocument();
    fireEvent.click(sheet.getByRole("button", { name: "Save text" }));

    await waitFor(() =>
      expect(server.sent("PATCH", "/api/pinterest/pins/p1")[0]?.body).toEqual({
        title: "Midnight Kiss",
        description: "A neon line-art take on Klimt's The Kiss.",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit text" })).toBeNull());
  });

  it("moves the pin to another day from a sheet of day chips", async () => {
    const pins = sevenPins();
    const server = serveWeek(pinWeek(pins));
    const swapped: Record<string, string> = { p1: slotAt(4), p4: slotAt(1) };
    server.on("POST", "/api/pinterest/pins/{pin}/move", () =>
      pinWeek(pins.map((p) => ({ ...p, slot_at: swapped[p.id] ?? p.slot_at }))),
    );
    const menu = await openMenu();
    fireEvent.click(menu.getByRole("button", { name: "Move to another day" }));

    const sheet = within(await screen.findByRole("dialog", { name: "Move to another day" }));
    fireEvent.click(sheet.getByRole("button", { name: "Thu Dec 31" }));

    await waitFor(() =>
      expect(server.sent("POST", "/api/pinterest/pins/p1/move")[0]?.body).toEqual({ slot: 4 }),
    );
    expect(await screen.findByRole("dialog", { name: "Thu Dec 31 · 4 of 7" })).toBeInTheDocument();
  });

  it("removes the pin and goes back to the list", async () => {
    const pins = sevenPins();
    const server = serveWeek(pinWeek(pins));
    answerEdits(server, pins);
    const menu = await openMenu();
    fireEvent.click(menu.getByRole("button", { name: "Remove" }));

    await waitFor(() =>
      expect(server.sent("PATCH", "/api/pinterest/pins/p1")[0]?.body).toEqual({
        status: "removed",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      await screen.findByRole("button", { name: "Mon Dec 28: no pin, tap to fill" }),
    ).toBeInTheDocument();
  });
});

describe("Fill on a phone", () => {
  it("fills an empty day from its own page and goes back to the list", async () => {
    const pins = sevenPins().filter((p) => p.id !== "p2");
    const server = serveWeek(pinWeek(pins));
    server.on("GET", "/api/pinterest/listings", () => [
      {
        name: "park-tee",
        title: "National Park Tee",
        section: null,
        shortlisted: false,
        reasons: { seasonal: [], units_sold: 0 },
      },
    ]);
    server.on("POST", "/api/pinterest/weeks/{week}/fill", () =>
      reviewPin({ id: "p8", slot_at: slotAt(2), listing_name: "park-tee", title: "Park" }),
    );
    renderPhone();

    fireEvent.click(await screen.findByRole("button", { name: "Tue Dec 29: no pin, tap to fill" }));
    const fill = within(await screen.findByRole("dialog", { name: "Fill Tuesday, Dec 29" }));
    fireEvent.click(await fill.findByRole("button", { name: "Pin National Park Tee" }));

    await waitFor(() =>
      expect(server.sent("POST", `/api/pinterest/weeks/${WEEK_ID}/fill`)[0]?.body).toEqual({
        slot: 2,
        listing: "park-tee",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      await screen.findByRole("button", { name: "Open Tue Dec 29 · 8 pm: Park" }),
    ).toBeInTheDocument();
  });
});
