import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  pinWeek,
  reviewPin,
  runningWeek,
  serveWeek,
  sevenPins,
  slotAt,
  WEEK_ID,
} from "../../test/pinterest";
import { renderAt } from "../../test/router";
import { drag, onPhone } from "../../test/touch";
import { PinterestPage } from "./PinterestPage";

/** Next week's pins under this week's last ones (interactions, *The weeks on the page*), on
 * Saturday Dec 26, once the next week is built and before the running one is over. */

const SATURDAY = new Date("2026-12-26T10:00:00-05:00");
const RUNNING_ID = "2026-12-21";

function renderWeeks(path = "/pinterest") {
  return renderAt(path, {
    "/pinterest": <PinterestPage />,
    "/pinterest/pin/:id": <PinterestPage />,
    "/pinterest/fill/:week/:slot": <PinterestPage />,
  });
}

const section = (name: string) => screen.findByRole("region", { name });
const card = (day: string) => screen.findByRole("button", { name: new RegExp(`^${day}: `) });
const listed = (name: string) =>
  within(screen.getByRole("list", { name: `${name}'s pins` })).getAllByRole("listitem");

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: SATURDAY }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Two weeks on a desktop", () => {
  it("shows this week's pins still to post over next week's to review", async () => {
    serveWeek([runningWeek(), pinWeek(sevenPins())]);
    renderWeeks();

    const now = await section("This week");
    expect(within(now).getByText("Dec 21 – Dec 27 · 2 still to post")).toBeInTheDocument();
    expect(listed("This week")).toHaveLength(2);
    expect(within(await card("Saturday Dec 26")).getByText("Scheduled")).toBeInTheDocument();
    expect(await card("Sunday Dec 27")).toBeInTheDocument();
    expect(
      within(await section("Next week")).getByText(
        "Dec 28 – Jan 3 · Every day, 8 pm ET · 0 of 7 approved",
      ),
    ).toBeInTheDocument();
    expect(listed("Next week")).toHaveLength(7);
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(["This week", "Next week"]);
  });

  it("opens on the first pin to review, and shows a scheduled one when its card is clicked", async () => {
    serveWeek([runningWeek(), pinWeek(sevenPins())]);
    renderWeeks();

    expect(await card("Monday Dec 28")).toHaveAttribute("aria-current", "true");
    fireEvent.click(await card("Saturday Dec 26"));

    expect(await card("Saturday Dec 26")).toHaveAttribute("aria-current", "true");
    expect(await card("Monday Dec 28")).not.toHaveAttribute("aria-current");
    expect(
      within(screen.getByRole("complementary")).getByText("Scheduled · Sat Dec 26"),
    ).toBeInTheDocument();
  });

  it("folds the pins this week is done with behind their count", async () => {
    serveWeek([runningWeek(), pinWeek(sevenPins())]);
    renderWeeks();

    const toggle = await screen.findByRole("button", { name: "5 earlier pins" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(listed("This week")).toHaveLength(7);
    expect(within(await card("Monday Dec 21")).getByText("Posted")).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(listed("This week")).toHaveLength(2);
  });

  it("keeps a past pin whose upload is still being checked on show", async () => {
    serveWeek([runningWeek({ r5: { status: "uploading" } }), pinWeek(sevenPins())]);
    renderWeeks();

    expect(within(await card("Friday Dec 25")).getByText("Uploading")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "4 earlier pins" })).toBeInTheDocument();
    expect(screen.getByText("Dec 21 – Dec 27 · 3 still to post")).toBeInTheDocument();
  });

  it("shows this week's posting warning on this week, and tries it again there", async () => {
    const reason = "Chrome isn't signed in to Pinterest";
    const server = serveWeek([runningWeek({}, { needs_you: reason }), pinWeek(sevenPins())]);
    server.on("POST", "/api/pinterest/weeks/{week}/retry", () => runningWeek());
    renderWeeks();

    const now = await section("This week");
    expect(within(now).getByText(new RegExp(reason))).toBeInTheDocument();
    expect(within(await section("Next week")).queryByText(new RegExp(reason))).toBeNull();
    fireEvent.click(within(now).getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(within(now).queryByText(new RegExp(reason))).toBeNull());
    expect(server.sent("POST", `/api/pinterest/weeks/${RUNNING_ID}/retry`)).toHaveLength(1);
    expect(listed("Next week")).toHaveLength(7);
  });

  it("changes a pin in its own week, and says a refusal there", async () => {
    const server = serveWeek([runningWeek(), pinWeek(sevenPins())]);
    server.on("PATCH", "/api/pinterest/pins/{pin}", ({ params }) =>
      params.pin === "p1"
        ? reviewPin({ id: "p1", status: "approved" })
        : Response.json({ detail: "That pin can't change now" }, { status: 422 }),
    );
    renderWeeks();

    fireEvent.click(within(await card("Monday Dec 28")).getByRole("button", { name: "Approve" }));
    expect(await screen.findByText(/1 of 7 approved/)).toBeInTheDocument();
    expect(listed("This week")).toHaveLength(2);

    fireEvent.click(within(await card("Tuesday Dec 29")).getByRole("button", { name: "Skip" }));
    const refused = "That pin can't change now";
    expect(await within(await section("Next week")).findByText(refused)).toBeInTheDocument();
    expect(within(await section("This week")).queryByText(refused)).toBeNull();
  });

  it("takes no drop from the other week", async () => {
    const waiting = { status: "approved" as const, locked: false };
    const server = serveWeek([runningWeek({ r7: waiting }), pinWeek(sevenPins())]);
    renderWeeks();
    const dataTransfer = { setData: () => undefined, dropEffect: "", effectAllowed: "" };

    fireEvent.dragStart(await card("Monday Dec 28"), { dataTransfer });
    const sunday = (await card("Sunday Dec 27")).closest("li") as HTMLElement;
    fireEvent.dragOver(sunday, { dataTransfer });
    expect(sunday).not.toHaveClass("is-target");
    fireEvent.drop(sunday, { dataTransfer });

    expect(server.sent("POST", "/api/pinterest/pins/p1/move")).toHaveLength(0);
  });

  it("heads a week still waiting for its last check Last week once the next one runs", async () => {
    vi.setSystemTime(new Date("2026-12-28T10:00:00-05:00"));
    const checked = runningWeek({ r6: { status: "posted" }, r7: { status: "uploading" } });
    serveWeek([checked, pinWeek(sevenPins(), { status: "running" })]);
    renderWeeks();

    expect(await section("Last week")).toBeInTheDocument();
    expect(await section("This week")).toBeInTheDocument();
    expect(await card("Sunday Dec 27")).toBeInTheDocument();
  });
});

describe("Two weeks on a phone", () => {
  beforeEach(() => onPhone());

  it("lists this week's pins still to post over next week's", async () => {
    serveWeek([runningWeek(), pinWeek(sevenPins())]);
    renderWeeks();

    await section("This week");
    expect(listed("This week").map((row) => row.firstChild?.textContent)).toEqual([
      "Sat Dec 26 · 8 pm",
      "Sun Dec 27 · 8 pm",
    ]);
    expect(listed("Next week")).toHaveLength(7);
    expect(screen.getByRole("button", { name: "5 earlier pins" })).toBeInTheDocument();
  });

  it("opens a push's pin in the running week, counted among that week's", async () => {
    const failed = { status: "approved" as const, locked: false, error: "No image at the URL" };
    serveWeek([runningWeek({ r7: failed }), pinWeek(sevenPins())]);
    renderWeeks("/pinterest/pin/r7");

    const page = await screen.findByRole("dialog", { name: "Sun Dec 27 · 7 of 7" });
    expect(within(page).getByText("No image at the URL")).toBeInTheDocument();
    expect(within(page).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("goes to the lists from the address of a pin no week on show has", async () => {
    serveWeek([runningWeek(), pinWeek(sevenPins())]);
    const { router } = renderWeeks("/pinterest/pin/2026-11-02-1");

    await waitFor(() => expect(router.state.location.pathname).toBe("/pinterest"));
    expect(await section("Next week")).toBeInTheDocument();
  });

  it("fills an empty day of the running week from that week's listings", async () => {
    const server = serveWeek([runningWeek({ r7: { slot_at: null } }), pinWeek(sevenPins())]);
    server.on("GET", "/api/pinterest/weeks/{week}/listings", ({ params }) => [
      {
        name: "park-tee",
        title: `Park for ${params.week}`,
        section: null,
        shortlisted: false,
        reasons: { seasonal: [], units_sold: 0 },
      },
    ]);
    server.on("POST", "/api/pinterest/weeks/{week}/fill", () =>
      reviewPin({ id: "r8", week_id: RUNNING_ID, slot_at: slotAt(0), title: "Park" }),
    );
    renderWeeks();

    fireEvent.click(await screen.findByRole("button", { name: "Sun Dec 27: no pin, tap to fill" }));
    fireEvent.click(await screen.findByRole("button", { name: `Pin Park for ${RUNNING_ID}` }));

    await waitFor(() =>
      expect(server.sent("POST", `/api/pinterest/weeks/${RUNNING_ID}/fill`)[0]?.body).toEqual({
        slot: 7,
        listing: "park-tee",
      }),
    );
    expect(server.sent("POST", `/api/pinterest/weeks/${WEEK_ID}/fill`)).toHaveLength(0);
    expect(
      await screen.findByRole("button", { name: "Open Sun Dec 27 · 8 pm: Park" }),
    ).toBeInTheDocument();
  });

  it("moves a pin by its slot in the week, not its row, while earlier days are folded", async () => {
    const waiting = { status: "approved" as const, locked: false };
    const server = serveWeek([runningWeek({ r6: waiting, r7: waiting }), pinWeek(sevenPins())]);
    server.on("POST", "/api/pinterest/pins/{pin}/move", () =>
      runningWeek({ r6: { ...waiting, title: "Swapped" }, r7: waiting }),
    );
    renderWeeks();
    await section("This week");
    vi.useFakeTimers();
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const slot = this.classList.contains("pl-row") ? this.parentElement : null;
      const top = slot ? [...(slot.parentElement?.children ?? [])].indexOf(slot) * 100 : 0;
      return { top, bottom: top + 90, height: 90, left: 0, right: 390, width: 390 } as DOMRect;
    });

    const [saturday] = listed("This week");
    const grip = within(saturday as HTMLElement).getByTitle("Drag to another day");
    act(() => drag(grip, [20, 45], [20, 160]));
    await act(async () => {
      vi.advanceTimersByTime(200);
      await Promise.resolve();
    });
    vi.useRealTimers();

    await waitFor(() =>
      expect(server.sent("POST", "/api/pinterest/pins/r6/move").map((t) => t.body)).toEqual([
        { slot: 7 },
      ]),
    );
  });
});
