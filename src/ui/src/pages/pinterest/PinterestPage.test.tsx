import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { must } from "../../test/helpers";
import { renderAt } from "../../test/router";
import type { components } from "../../api/schema";
import {
  pinWeek,
  reviewPin,
  serveWeek,
  sevenPins,
  slotAt,
  videoPin,
  WEEK_ID,
} from "../../test/pinterest";
import { PinterestPage } from "./PinterestPage";
import type { Pattern } from "./week";

function renderWeek() {
  return renderAt("/pinterest", {
    "/pinterest": <PinterestPage />,
    "/pinterest/year": <PinterestPage />,
  });
}

describe("PinterestPage: the desktop week", () => {
  it("heads the week with its dates, schedule and how many are approved", async () => {
    const pins = sevenPins().map((p) =>
      p.id === "p2" ? { ...p, status: "approved" as const } : p,
    );
    serveWeek(pinWeek(pins));
    renderWeek();

    expect(
      await screen.findByText("Dec 28 – Jan 3 · Every day, 8 pm ET · 1 of 7 approved"),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Next week" })).toHaveAttribute("aria-selected", "true");
  });

  it("names the posting days for three a week", async () => {
    const at = [slotAt(1), slotAt(3), slotAt(5)];
    const week = pinWeek([], {}, 0);
    week.slots = at.map((when, i) => ({
      slot: i + 1,
      at: when,
      pin: reviewPin({ id: `p${i + 1}`, slot_at: when }),
    }));
    serveWeek(week);
    renderWeek();

    expect(
      await screen.findByText("Dec 28 – Jan 3 · Mon, Wed, Fri, 8 pm ET · 0 of 3 approved"),
    ).toBeInTheDocument();
  });

  it("selects the first pin to review on load, and another when its card is clicked", async () => {
    const pins = sevenPins().map((p) =>
      p.id === "p1" ? { ...p, status: "approved" as const } : p,
    );
    serveWeek(pinWeek(pins));
    renderWeek();

    expect(await card("Tuesday Dec 29")).toHaveAttribute("aria-current", "true");
    expect(panel()).toHaveAccessibleName("Tuesday pin");

    fireEvent.click(await card("Thursday Dec 31"));
    expect(await card("Thursday Dec 31")).toHaveClass("is-sel");
    expect(panel()).toHaveAccessibleName("Thursday pin");
  });

  it("approves, skips and undoes a pin from its row", async () => {
    const server = serveWeek(pinWeek(sevenPins()));
    server.on("PATCH", "/api/pinterest/pins/{pin}", ({ params, body }) =>
      reviewPin({
        id: params.pin ?? "",
        slot_at: slotAt(Number(params.pin?.slice(1))),
        ...(body as object),
      }),
    );
    renderWeek();

    const monday = await card("Monday Dec 28");
    fireEvent.click(within(monday).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(within(monday).getByText("Approved")).toBeInTheDocument());
    expect(await screen.findByText(/1 of 7 approved/)).toBeInTheDocument();

    fireEvent.click(within(monday).getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(within(monday).getByRole("button", { name: "Skip" })).toBeInTheDocument(),
    );
    fireEvent.click(within(monday).getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(within(monday).getByText("Skipped")).toBeInTheDocument());

    await waitFor(() =>
      expect(server.sent("PATCH", "/api/pinterest/pins/p1").map((t) => t.body)).toEqual([
        { status: "approved" },
        { status: "pending" },
        { status: "skipped" },
      ]),
    );
  });

  it("approves every pin whose image is ready with Approve all", async () => {
    const pins = sevenPins().map((p) =>
      p.id === "p3" ? { ...p, media: { render: "pending" as const } } : p,
    );
    const server = serveWeek(pinWeek(pins));
    server.on("POST", "/api/pinterest/weeks/{week}/approve-all", () =>
      pinWeek(pins.map((p) => (p.id === "p3" ? p : { ...p, status: "approved" as const }))),
    );
    renderWeek();

    fireEvent.click(await screen.findByRole("button", { name: "Approve all 6" }));

    expect(await screen.findByText(/6 of 7 approved/)).toBeInTheDocument();
    expect(server.sent("POST", `/api/pinterest/weeks/${WEEK_ID}/approve-all`)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Approve all/ })).not.toBeInTheDocument();
  });

  it("swaps two pins by dragging one card onto another, landing once the answer is in", async () => {
    const pins = sevenPins();
    const server = serveWeek(pinWeek(pins));
    // Slower than the landing: it must still play on the cards in their new places.
    server.on("POST", "/api/pinterest/pins/{pin}/move", async () => {
      await new Promise((done) => setTimeout(done, 600));
      return pinWeek(pins.map((p) => ({ ...p, slot_at: SWAPPED[p.id] ?? p.slot_at })));
    });
    renderWeek();

    const monday = await card("Monday Dec 28");
    fireEvent.dragStart(monday, { dataTransfer });
    const wednesday = await card("Wednesday Dec 30");
    fireEvent.dragOver(slotOf(wednesday), { dataTransfer });
    expect(wednesday).toHaveClass("is-leaving");
    expect(slotOf(wednesday)).toHaveClass("is-target");
    fireEvent.drop(slotOf(wednesday), { dataTransfer });

    await waitFor(() =>
      expect(server.sent("POST", "/api/pinterest/pins/p1/move")[0]?.body).toEqual({ slot: 3 }),
    );
    await waitFor(() =>
      expect(card("Wednesday Dec 30")).resolves.toHaveAccessibleName("Wednesday Dec 30: listing-1"),
    );
    expect(await card("Wednesday Dec 30")).toHaveClass("is-landed");
    expect(await card("Monday Dec 28")).toHaveClass("is-landed");
  });

  it("moves a pin to an empty slot it is dropped on", async () => {
    const pins = sevenPins().filter((p) => p.id !== "p5");
    const server = serveWeek(pinWeek(pins));
    server.on("POST", "/api/pinterest/pins/{pin}/move", () =>
      pinWeek(pins.map((p) => (p.id === "p1" ? { ...p, slot_at: slotAt(5) } : p))),
    );
    renderWeek();

    const friday = await card("Friday Jan 1");
    expect(friday).toHaveAccessibleName("Friday Jan 1: no pin");
    fireEvent.dragStart(await card("Monday Dec 28"), { dataTransfer });
    fireEvent.dragOver(slotOf(friday), { dataTransfer });
    fireEvent.drop(slotOf(friday), { dataTransfer });

    await waitFor(() =>
      expect(server.sent("POST", "/api/pinterest/pins/p1/move")[0]?.body).toEqual({ slot: 5 }),
    );
    expect(
      await screen.findByRole("button", { name: "Friday Jan 1: listing-1" }),
    ).toBeInTheDocument();
    expect(await card("Monday Dec 28")).toHaveAccessibleName("Monday Dec 28: no pin");
  });

  it("gives a pin gone to Pinterest no handle and takes no drop on it", async () => {
    const pins = sevenPins().map((p) =>
      p.id === "p2" ? { ...p, status: "scheduled" as const, locked: true } : p,
    );
    const server = serveWeek(pinWeek(pins));
    renderWeek();

    const tuesday = await card("Tuesday Dec 29");
    expect(tuesday).not.toHaveAttribute("draggable", "true");
    expect(within(tuesday).getByText("Scheduled")).toBeInTheDocument();
    expect(within(tuesday).queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();

    fireEvent.dragStart(await card("Monday Dec 28"), { dataTransfer });
    fireEvent.dragOver(slotOf(tuesday), { dataTransfer });
    expect(tuesday).not.toHaveClass("is-leaving");
    fireEvent.drop(slotOf(tuesday), { dataTransfer });
    expect(server.sent("POST", "/api/pinterest/pins/p1/move")).toHaveLength(0);
  });

  it("heads the panel with Pin and Details, the status chip with its day, and Remove", async () => {
    serveWeek(pinWeek(sevenPins()));
    renderWeek();

    const row = await panelTabRow();
    expect(
      within(row)
        .getAllByRole("tab")
        .map((t) => t.textContent),
    ).toEqual(["Pin", "Details"]);
    expect(within(row).getByText("To review · Mon Dec 28")).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Remove" })).toBeInTheDocument();
    expect(within(panel()).getByRole("img", { name: "listing-1 pin" })).toBeInTheDocument();

    fireEvent.click(within(row).getByRole("tab", { name: "Details" }));
    expect(
      await within(panel()).findByText("Seasonal · New Years Eve in 3 days"),
    ).toBeInTheDocument();
    expect(within(panel()).getByText("Mon Dec 28, 8:00 pm ET")).toBeInTheDocument();
    expect(within(panel()).getByRole("link", { name: "Listing title 1" })).toHaveAttribute(
      "href",
      "/listings/listing-1",
    );
    expect(within(panel()).getByRole("link", { name: "Etsy ↗" })).toHaveAttribute(
      "href",
      "https://naturallyinkedstudio.etsy.com/listing/111",
    );
  });

  it("says why a pin posting after its occasion began, with one version", async () => {
    const server = serveWeek(pinWeek(sevenPins()));
    server.on("GET", "/api/pinterest/options/{pin}", () => ({
      mockups: [],
      colours: [],
      artwork: false,
      variants: [
        {
          id: "v7",
          title: "Pin title 7",
          description: "Words",
          keywords: [],
          created_at: "2026-12-26T09:00:00Z",
        },
      ],
      boards: [],
    }));
    renderWeek();

    fireEvent.click(await card("Sunday Jan 3"));
    await openDetails();
    expect(
      await within(panel()).findByText("Seasonal · New Years Eve since Dec 31"),
    ).toBeInTheDocument();
    expect(within(panel()).getByText("Title and description · 1 version")).toBeInTheDocument();
  });

  it("re-renders a pin with another mockup, its image spinning until the new one is ready", async () => {
    let week = pinWeek(sevenPins());
    const server = serveWeek(week);
    server.on("GET", "/api/pinterest/weeks/current", () => week);
    server.on("POST", "/api/pinterest/pins/{pin}/image", ({ body }) => {
      const changed = reviewPin({
        id: "p1",
        listing_name: "listing-1",
        source: { mockup: (body as { mockup: string }).mockup },
        media: { render: "pending" },
        media_url: null,
      });
      week = pinWeek([changed, ...sevenPins().slice(1)]);
      return changed;
    });
    renderWeek();

    await openDetails();
    fireEvent.click(await within(panel()).findByRole("button", { name: "Change image" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Mockup 2" }));

    await waitFor(() =>
      expect(server.sent("POST", "/api/pinterest/pins/p1/image")[0]?.body).toEqual({
        pattern: "mockup",
        mockup: "listings/a/mockups/2.jpg",
      }),
    );
    expect(await within(await card("Monday Dec 28")).findByText("Rendering…")).toBeInTheDocument();
    expect(within(panel()).getByRole("button", { name: "Rendering…" })).toBeDisabled();
    expect(
      within(await card("Monday Dec 28")).getByRole("button", { name: "Approve" }),
    ).toBeDisabled();

    week = pinWeek(sevenPins());
    await waitFor(
      () => expect(within(panel()).getByRole("button", { name: "Change image" })).toBeEnabled(),
      { timeout: 4000 },
    );
  });

  it("offers artwork alone on each colour", async () => {
    const server = serveWeek(pinWeek(sevenPins()));
    server.on("POST", "/api/pinterest/pins/{pin}/image", () => reviewPin({ id: "p1" }));
    renderWeek();

    await openDetails();
    fireEvent.click(await within(panel()).findByRole("button", { name: "Change image" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Artwork on Navy" }));

    await waitFor(() =>
      expect(server.sent("POST", "/api/pinterest/pins/p1/image")[0]?.body).toEqual({
        pattern: "artwork",
        colour: "#1f2a44",
      }),
    );
  });

  it("edits the text with its counters, and shows the hand version as Edited", async () => {
    const server = serveWeek(pinWeek(sevenPins()));
    server.on("PATCH", "/api/pinterest/pins/{pin}", ({ body }) =>
      reviewPin({ id: "p1", listing_name: "listing-1", variant_id: null, ...(body as object) }),
    );
    renderWeek();

    await openDetails();
    expect(
      await within(panel()).findByText("Title and description · 2 versions"),
    ).toBeInTheDocument();
    fireEvent.click(within(panel()).getByRole("button", { name: "Edit text" }));
    expect(within(panel()).getByText("11 / 100")).toBeInTheDocument();
    expect(within(panel()).getByText("41 / 500")).toBeInTheDocument();
    fireEvent.change(within(panel()).getByLabelText("Title"), { target: { value: "My title" } });
    expect(within(panel()).getByText("8 / 100")).toBeInTheDocument();
    expect(within(panel()).getByLabelText("Title")).toHaveAttribute("maxLength", "100");
    expect(within(panel()).getByLabelText("Description")).toHaveAttribute("maxLength", "500");
    fireEvent.click(within(panel()).getByRole("button", { name: "Save text" }));

    await waitFor(() =>
      expect(server.sent("PATCH", "/api/pinterest/pins/p1")[0]?.body).toEqual({
        title: "My title",
        description: "A neon line-art take on Klimt's The Kiss.",
      }),
    );
    expect(
      await within(panel()).findByText("Title and description · 3 versions"),
    ).toBeInTheDocument();
    const edited = within(panel()).getByRole("radio", { name: /My title/ });
    expect(edited).toBeChecked();
    expect(within(panel()).getByText("Edited")).toBeInTheDocument();
  });

  it("picks another version of the title and description", async () => {
    const server = serveWeek(pinWeek(sevenPins()));
    server.on("PATCH", "/api/pinterest/pins/{pin}", () =>
      reviewPin({ id: "p1", variant_id: "v2" }),
    );
    renderWeek();

    await openDetails();
    fireEvent.click(await within(panel()).findByRole("radio", { name: /Reimagined for NYE/ }));

    await waitFor(() =>
      expect(server.sent("PATCH", "/api/pinterest/pins/p1")[0]?.body).toEqual({ variant_id: "v2" }),
    );
  });

  it("lists every stored version, a used one marked Used", async () => {
    const server = serveWeek(pinWeek(sevenPins()));
    server.on("GET", "/api/pinterest/options/{pin}", () => ({
      mockups: [],
      colours: [],
      artwork: false,
      variants: [1, 2, 3].map((n) => ({
        id: `v${n}`,
        title: `Version ${n}`,
        description: "Words",
        keywords: [],
        created_at: "2026-12-01T09:00:00Z",
        used_at: n === 2 ? "2026-12-08T20:00:00Z" : null,
      })),
      boards: [],
    }));
    renderWeek();

    await openDetails();
    expect(
      await within(panel()).findByText("Title and description · 3 versions"),
    ).toBeInTheDocument();
    const used = within(panel())
      .getByRole("radio", { name: /Version 2/ })
      .closest("label");
    expect(used).toHaveTextContent("Used");
    const fresh = within(panel())
      .getByRole("radio", { name: /Version 3/ })
      .closest("label");
    expect(fresh).not.toHaveTextContent("Used");
  });

  it("changes the board, or names a new one with New board…", async () => {
    const server = serveWeek(pinWeek(sevenPins()));
    server.on("PATCH", "/api/pinterest/pins/{pin}", ({ body }) => {
      const board = (body as { board: string }).board;
      return reviewPin({ id: "p1", board, new_board: board === "Valentines Shirts" });
    });
    renderWeek();

    await openDetails();
    const select = await within(panel()).findByRole("combobox", { name: "Board" });
    await waitFor(() =>
      expect(
        within(select)
          .getAllByRole("option")
          .map((o) => o.textContent),
      ).toEqual(["Art Lover Shirts", "New Years Eve Shirts", "New board…"]),
    );
    fireEvent.change(select, { target: { value: "Art Lover Shirts" } });
    await waitFor(() => expect(select).toHaveValue("Art Lover Shirts"));

    fireEvent.change(select, { target: { value: "__new" } });
    expect(within(panel()).queryByRole("combobox", { name: "Board" })).not.toBeInTheDocument();
    fireEvent.change(within(panel()).getByLabelText("New board name"), {
      target: { value: "Valentines Shirts" },
    });
    fireEvent.click(within(panel()).getByRole("button", { name: "Use" }));

    await waitFor(() =>
      expect(server.sent("PATCH", "/api/pinterest/pins/p1").map((t) => t.body)).toEqual([
        { board: "Art Lover Shirts" },
        { board: "Valentines Shirts" },
      ]),
    );
    expect(await within(panel()).findByText("New board")).toBeInTheDocument();
    expect(within(panel()).getByRole("combobox", { name: "Board" })).toHaveValue(
      "Valentines Shirts",
    );
  });

  it("moves a pin to another day with the day chips", async () => {
    const server = serveWeek(pinWeek(sevenPins()));
    server.on("POST", "/api/pinterest/pins/{pin}/move", () => pinWeek(sevenPins()));
    renderWeek();

    await openDetails();
    expect(within(panel()).getByRole("button", { name: "Mon Dec 28" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(within(panel()).getByRole("button", { name: "Thu Dec 31" }));

    await waitFor(() =>
      expect(server.sent("POST", "/api/pinterest/pins/p1/move")[0]?.body).toEqual({ slot: 4 }),
    );
  });

  it("removes a pin, leaving its slot to fill", async () => {
    const server = serveWeek(pinWeek(sevenPins()));
    server.on("PATCH", "/api/pinterest/pins/{pin}", () =>
      reviewPin({ id: "p1", status: "removed", slot_at: null, locked: true }),
    );
    renderWeek();

    fireEvent.click(within(await panelTabRow()).getByRole("button", { name: "Remove" }));

    await waitFor(() =>
      expect(server.sent("PATCH", "/api/pinterest/pins/p1")[0]?.body).toEqual({
        status: "removed",
      }),
    );
    expect(await screen.findByRole("heading", { name: "No pin on Monday" })).toBeInTheDocument();
    expect(await card("Monday Dec 28")).toHaveAccessibleName("Monday Dec 28: no pin");
    expect(within(panel()).getByRole("button", { name: "Fill" })).toBeInTheDocument();
  });

  it("fills an empty slot with a listing found by search, shortlisted ones first", async () => {
    const pins = sevenPins().filter((p) => p.id !== "p2");
    const server = serveWeek(pinWeek(pins));
    server.on("GET", "/api/pinterest/listings", ({ query }) =>
      [
        fillListing("cheers-2027", "Cheers to 2027 Shirt", true),
        fillListing("park-tee", "National Park Tee", false),
      ].filter((l) => l.title.toLowerCase().includes(query.get("q") ?? "")),
    );
    server.on("POST", "/api/pinterest/weeks/{week}/fill", () =>
      reviewPin({
        id: "p8",
        slot_at: slotAt(2),
        listing_name: "park-tee",
        reasons: { seasonal: [], units_sold: 0 },
      }),
    );
    renderWeek();

    const tuesday = await card("Tuesday Dec 29");
    fireEvent.click(within(tuesday).getByRole("button", { name: "Fill" }));
    const fill = await screen.findByRole("complementary", { name: "Fill Tuesday, Dec 29" });
    expect(await within(fill).findByText("On this week's shortlist")).toBeInTheDocument();
    fireEvent.change(within(fill).getByLabelText("Search listings"), { target: { value: "park" } });
    await waitFor(() =>
      expect(within(fill).queryByText("Cheers to 2027 Shirt")).not.toBeInTheDocument(),
    );
    fireEvent.click(within(fill).getByRole("button", { name: "Pin National Park Tee" }));

    await waitFor(() =>
      expect(server.sent("POST", `/api/pinterest/weeks/${WEEK_ID}/fill`)[0]?.body).toEqual({
        slot: 2,
        listing: "park-tee",
      }),
    );
    expect(await card("Tuesday Dec 29")).toHaveAccessibleName("Tuesday Dec 29: park-tee");
    expect(within(await card("Tuesday Dec 29")).getByText("Your pick")).toBeInTheDocument();
  });

  it("says when the week is still being prepared, and when days have no pin after a timeout", async () => {
    serveWeek(pinWeek(sevenPins().slice(0, 5), { timed_out: true }));
    renderWeek();

    expect(
      await screen.findByText("2 days have no pin. Fill them or leave them empty."),
    ).toBeInTheDocument();
  });

  it("shows the pins added so far while the agent is building", async () => {
    serveWeek(pinWeek(sevenPins().slice(0, 2), { status: "building" }));
    renderWeek();

    expect(await screen.findByText("Preparing next week's pins…")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Next week" })).toBeInTheDocument();
    expect(await card("Monday Dec 28")).toHaveAccessibleName("Monday Dec 28: listing-1");
  });

  it("shows a failed render as a broken picture that can't be approved", async () => {
    const pins = sevenPins().map((p) =>
      p.id === "p1" ? { ...p, media: { render: "failed" as const, render_error: "No mockup" } } : p,
    );
    serveWeek(pinWeek(pins));
    renderWeek();

    const monday = await card("Monday Dec 28");
    expect(
      within(monday).getByRole("img", { name: "The image didn't render" }),
    ).toBeInTheDocument();
    expect(within(monday).getByRole("button", { name: "Approve" })).toBeDisabled();
    await openDetails();
    expect(within(panel()).getByRole("button", { name: "Change image" })).toBeEnabled();
  });

  it("plays a slideshow muted and looping in the Pin tab, paused and played by its button", async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    serveWeek(pinWeek([videoPin({ id: "p1" }), ...sevenPins().slice(1)]));
    const { container } = renderWeek();

    await card("Monday Dec 28");
    const clip = must(panel().querySelector("video"));
    expect(clip).toHaveAttribute("src", "/api/pinterest/pins/p1/media?v=1");
    expect(clip).toHaveAttribute("poster", "/api/pinterest/pins/p1/cover?v=1");
    expect(clip.muted).toBe(true);
    expect(clip.loop).toBe(true);
    expect(clip).toHaveAttribute("playsinline");
    // The row's thumbnail is the cover, not the video.
    expect(
      container.querySelector("li img[src='/api/pinterest/pins/p1/cover?v=1']"),
    ).not.toBeNull();

    Object.defineProperty(clip, "paused", { value: false, configurable: true });
    fireEvent.click(within(panel()).getByRole("button", { name: "Pause video" }));
    expect(pause).toHaveBeenCalledTimes(1);
    Object.defineProperty(clip, "paused", { value: true, configurable: true });
    fireEvent.pause(clip);
    fireEvent.click(within(panel()).getByRole("button", { name: "Play video" }));
    expect(play).toHaveBeenCalledTimes(1);
    fireEvent.play(clip);
    expect(within(panel()).getByRole("button", { name: "Pause video" })).toBeInTheDocument();
  });

  it("frames a plain mockup and a slideshow square, an AI scene and artwork alone 2:3", async () => {
    const patterns: Pattern[] = ["mockup", "model", "flatlay", "artwork"];
    const pins = sevenPins().map((p, i) => ({ ...p, pattern: patterns[i] ?? "mockup" }));
    pins[4] = videoPin({ id: "p5", slot_at: slotAt(5) });
    serveWeek(pinWeek(pins));
    renderWeek();

    const frame = async (day: string) => must((await card(day)).querySelector("figure"));
    expect(await frame("Monday Dec 28")).toHaveClass("pp-img--square");
    expect(await frame("Tuesday Dec 29")).not.toHaveClass("pp-img--square");
    expect(await frame("Wednesday Dec 30")).not.toHaveClass("pp-img--square");
    expect(await frame("Thursday Dec 31")).not.toHaveClass("pp-img--square");
    expect(await frame("Friday Jan 1")).toHaveClass("pp-img--square");
  });

  it("labels a running week This week", async () => {
    serveWeek(pinWeek(sevenPins(), { status: "running" }));
    renderWeek();

    expect(await screen.findByRole("tab", { name: "This week" })).toBeInTheDocument();
  });

  it("says when there is no pin week yet", async () => {
    serveWeek(pinWeek([])).on("GET", "/api/pinterest/weeks/current", () =>
      Response.json({ detail: "No pin week yet" }, { status: 404 }),
    );
    renderWeek();

    expect(await screen.findByRole("heading", { name: "No pin week yet" })).toBeInTheDocument();
  });

  it("opens This Year from its tab", async () => {
    serveWeek(pinWeek(sevenPins())).on("GET", "/api/pinterest/occasions", () => ({
      revision: "r1",
      occasions: [],
      sections: [],
    }));
    renderWeek();
    await card("Monday Dec 28");

    fireEvent.click(screen.getByRole("tab", { name: "This Year" }));
    expect(await screen.findByRole("button", { name: "Add occasion" })).toBeInTheDocument();
  });
});

const SWAPPED: Record<string, string> = { p1: slotAt(3), p3: slotAt(1) };

const dataTransfer = {
  setData: () => undefined,
  getData: () => "",
  dropEffect: "",
  effectAllowed: "",
};

async function card(day: string): Promise<HTMLElement> {
  return screen.findByRole("button", { name: new RegExp(`^${day}: `) });
}

function slotOf(row: HTMLElement): HTMLElement {
  const slot = row.closest("li");
  if (slot === null) throw new Error("no slot");
  return slot;
}

function panel(): HTMLElement {
  return screen.getByRole("complementary");
}

async function panelTabRow(): Promise<HTMLElement> {
  const tabs = await within(await screen.findByRole("complementary")).findByRole("tablist", {
    name: "Pin",
  });
  const row = tabs.parentElement;
  if (row === null) throw new Error("no tab row");
  return row;
}

async function openDetails() {
  fireEvent.click(within(await panelTabRow()).getByRole("tab", { name: "Details" }));
}

function fillListing(
  name: string,
  title: string,
  shortlisted: boolean,
): components["schemas"]["FillListing"] {
  return { name, title, section: null, shortlisted, reasons: { seasonal: [], units_sold: 0 } };
}
