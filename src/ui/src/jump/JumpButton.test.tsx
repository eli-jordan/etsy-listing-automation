import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { AppShell } from "../shell/AppShell";
import { fakeApi } from "../test/api";
import { fakeBackup, backupsOn } from "../test/backup";
import { fakeBatches } from "../test/batches";
import { deferred } from "../test/helpers";
import { fakeListings, listingSummary } from "../test/listings";
import { orderRow, serveOrders } from "../test/orders";
import { onPhone } from "../test/touch";

const HANNAH = orderRow({ ship_by: "2026-12-10T12:00:00Z" });
const MARCO = orderRow({
  receipt: 4270811257,
  buyer_first_name: "Marco",
  next: "Check revision 1",
  ship_by: "2026-12-09T12:00:00Z",
});

const pageRendered = vi.fn();
function Page() {
  pageRendered();
  return <input aria-label="Notes" />;
}

function renderAt(path: string, page = <Page />) {
  const router = createMemoryRouter(
    [{ element: <AppShell />, children: [{ path: "*", element: page }] }],
    { initialEntries: [path] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

const ctrlK = () =>
  fireEvent.keyDown(document.activeElement ?? window, { key: "k", ctrlKey: true });
const box = () => screen.queryByRole("dialog", { name: "Search or jump to" });
const field = () => screen.getByRole("combobox");
const highlighted = () => {
  const option = screen.getByRole("option", { selected: true });
  expect(field()).toHaveAttribute("aria-activedescendant", option.id);
  return option.textContent;
};
const results = () =>
  Object.fromEntries(
    screen.getAllByRole("group").map((group) => [
      document.getElementById(group.getAttribute("aria-labelledby") ?? "")?.textContent,
      within(group)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ]),
  );
async function openBox(path = "/") {
  const shown = renderAt(path);
  ctrlK();
  await waitFor(() => expect(field()).toHaveFocus());
  return shown;
}

beforeEach(() => {
  localStorage.clear();
  fakeListings().listListings.mockResolvedValue([
    listingSummary({ name: "moon-phases", section: "Night sky" }),
    listingSummary({ name: "take-a-hike" }),
  ]);
  fakeBackup().getBackupStatus.mockResolvedValue(backupsOn());
  fakeBatches().listBatches.mockResolvedValue([]);
  serveOrders({ orders: [HANNAH, MARCO], needs_you: 2 });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("opening and closing", () => {
  it("opens from inside a field, and Escape or another Ctrl K gives the field back", async () => {
    const user = userEvent.setup();
    renderAt("/");
    const notes = screen.getByLabelText("Notes");
    await user.type(notes, "half a thou");

    ctrlK();
    await waitFor(() => expect(field()).toHaveFocus());
    await user.keyboard("{Escape}");
    expect(box()).toBeNull();
    expect(notes).toHaveFocus();
    expect(notes).toHaveValue("half a thou");

    ctrlK();
    expect(field()).toHaveFocus();
    ctrlK();
    expect(box()).toBeNull();
    expect(notes).toHaveFocus();
  });

  it("opens from the button in the sidebar, and a press outside closes it", async () => {
    const user = userEvent.setup();
    renderAt("/");
    await user.click(screen.getByRole("button", { name: "Search or jump to" }));
    await waitFor(() => expect(field()).toHaveFocus());
    await user.click(screen.getByTestId("jump-outside"));
    expect(box()).toBeNull();
  });

  it("takes ⌘K on a Mac, and leaves its Ctrl K to the text it edits", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("(Macintosh; Intel Mac OS X 10_15_7)");
    renderAt("/");
    expect(screen.getByText("⌘K")).toBeInTheDocument();
    expect(ctrlK()).toBe(true);
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(await screen.findByRole("combobox")).toHaveFocus();
  });

  it("does nothing for a held key, or one pressed with Shift or Alt", () => {
    renderAt("/");
    for (const more of [{ repeat: true }, { shiftKey: true }, { altKey: true }])
      fireEvent.keyDown(window, { key: "k", ctrlKey: true, ...more });
    ctrlK();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true, repeat: true });
    return waitFor(() => expect(box()).toBeInTheDocument());
  });

  it("takes what is typed while its code is on its way, so the page does not", async () => {
    const user = userEvent.setup();
    renderAt("/");
    const notes = screen.getByLabelText("Notes");
    notes.focus();
    ctrlK();
    expect(box()).toBeNull();
    await user.keyboard("mo");
    await waitFor(() => expect(field()).toHaveFocus());
    expect(field()).toHaveValue("mo");
    expect(notes).toHaveValue("");

    await user.keyboard("{Escape}");
    ctrlK();
    expect(field()).toHaveValue("");
  });

  it("doesn't open over another dialog", async () => {
    renderAt(
      "/",
      <ConfirmDialog
        title="Delete it?"
        confirmLabel="Delete"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    ctrlK();
    await act(() => import("./JumpBox"));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("isn't there on a phone", async () => {
    onPhone();
    renderAt("/");
    ctrlK();
    await act(() => import("./JumpBox"));
    expect(box()).toBeNull();
    expect(screen.queryByRole("button", { name: "Search or jump to" })).toBeNull();
  });
});

describe("before typing", () => {
  it("offers what was opened last, even after a reload, then the orders that need the seller", async () => {
    const { router, unmount } = renderAt("/listings/moon-phases/pricing");
    await act(() => router.navigate("/listings/deleted-since"));
    await act(() => router.navigate("/orders/4271093384"));
    unmount();

    await openBox();
    await waitFor(() =>
      expect(results()).toEqual({
        "Back to": [
          "Hannah: Pick the design for Hannah's proof#4271093384↵",
          "moon-phasesNight sky",
        ],
        Orders: ["Marco: Check revision 1#4270811257"],
        Do: ["→New listing", "→New batch from designs", "→Review next week's pins"],
      }),
    );
  });

  it("shows what is known at once, and the rest without moving the highlight", async () => {
    const listings = deferred<ReturnType<typeof listingSummary>[]>();
    fakeListings().listListings.mockReturnValue(listings.promise);
    localStorage.setItem("jump-recents", "/listings/moon-phases");
    await openBox();
    await waitFor(() => expect(Object.keys(results())).toEqual(["Orders", "Do"]));
    const first = highlighted();

    await act(async () => listings.resolve([listingSummary({ name: "moon-phases" })]));
    await waitFor(() => expect(results()["Back to"]).toEqual(["moon-phases"]));
    expect(highlighted()).toBe(first);
  });
});

describe("typing", () => {
  it("asks the server for nothing and leaves the page alone", async () => {
    await openBox();
    await screen.findByRole("option", { name: /Marco/ });
    const { taken } = fakeApi();
    await waitFor(() => expect(taken.map(({ path }) => path)).toContain("/api/batches"));
    vi.useFakeTimers();
    const before = { asked: taken.length, page: pageRendered.mock.calls.length };
    for (const typed of ["m", "mo", "moo", "moon", "moon ", "moon p"]) {
      fireEvent.change(field(), { target: { value: typed } });
      vi.advanceTimersByTime(100);
    }
    vi.useRealTimers();
    expect(results()).toEqual({ Listings: ["moon-phasesNight sky↵"] });
    expect({ asked: taken.length, page: pageRendered.mock.calls.length }).toEqual(before);
  });

  it("says when nothing matches, but not before every list is there", async () => {
    const batches = deferred<never[]>();
    fakeBatches().listBatches.mockReturnValue(batches.promise);
    await openBox();
    fireEvent.change(field(), { target: { value: "zebra" } });
    expect(screen.queryByText(/Nothing matches/)).toBeNull();
    await act(async () => batches.resolve([]));
    expect(await screen.findByText("Nothing matches “zebra”")).toBeInTheDocument();
    expect(field()).toHaveAttribute("aria-expanded", "false");
  });
});

describe("the highlight", () => {
  it("moves with the arrows, stops at either end, and Enter opens the result", async () => {
    const user = userEvent.setup();
    const { router } = await openBox();
    await screen.findByRole("option", { name: /Marco/ });
    fireEvent.change(field(), { target: { value: "new" } });
    expect(highlighted()).toContain("New listing");
    await user.keyboard("{ArrowUp}");
    expect(highlighted()).toContain("New listing");
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(highlighted()).toContain("New batch from designs");
    expect(field()).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(router.state.location.pathname).toBe("/batches/new");
    expect(box()).toBeNull();
  });

  it("follows a pointer that moves, and a click opens the result", async () => {
    const user = userEvent.setup();
    const { router } = await openBox();
    const marco = await screen.findByRole("option", { name: /Marco/ });
    fireEvent.mouseMove(marco);
    expect(highlighted()).toContain("Marco");
    await user.click(marco);
    expect(router.state.location.pathname).toBe("/orders/4270811257");
    expect(box()).toBeNull();
  });

  it("loads the page it rests on for 150 ms", async () => {
    await openBox();
    const hannah = await screen.findByRole("option", { name: /Hannah/ });
    const asked = () => fakeApi().sent("GET", "/api/orders/4271093384").length;
    vi.useFakeTimers();
    fireEvent.mouseMove(hannah);
    vi.advanceTimersByTime(149);
    expect(asked()).toBe(0);
    vi.advanceTimersByTime(1);
    vi.useRealTimers();
    expect(asked()).toBe(1);
  });
});

it("goes to every page the sidebar does, under the same names", async () => {
  serveOrders();
  renderAt("/");
  const sidebar = screen
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);
  const { prepare } = await import("./entries");
  const pages = prepare({ orders: [], listings: [], batches: [] })
    .filter(({ group }) => group === "Go to")
    .map(({ label, to }) => [label, to]);
  expect(pages).toEqual(sidebar);
});
