import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { serveOrders } from "../test/orders";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMemoryRouter,
  createRoutesFromElements,
  Route,
  RouterProvider,
} from "react-router-dom";
import { fakeBackup } from "../test/backup";
import type { BackupStatus } from "../api/backup";
import { fakeListings } from "../test/listings";
import { refusal } from "../test/api";
import { backupsOn, backupWarning } from "../test/backup";
import { deferred } from "../test/helpers";
import { listenForPushOpens } from "../push/useOpenFromPush";
import { type FakePush, installPush } from "../test/push";
import { onPhone } from "../test/touch";
import { AppShell } from "./AppShell";
import { FAST_POLL_MS, SLOW_POLL_MS } from "./backupStatus";

function renderAt(path: string) {
  const routes = createRoutesFromElements(
    <Route element={<AppShell />}>
      <Route path="/" element={<p>dashboard content</p>} />
      <Route path="/listings" element={<p>listings content</p>} />
      <Route path="/listings/:name" element={<p>editor content</p>} />
      <Route path="/templates" element={<p>templates content</p>} />
      <Route path="/listing-templates" element={<p>listing templates content</p>} />
      <Route path="/listing-templates/new" element={<p>new listing template</p>} />
      <Route path="/batches/*" element={<p>batches content</p>} />
      <Route path="/admin" element={<p>admin content</p>} />
      <Route path="/orders/*" element={<p>orders content</p>} />
      <Route path="/pinterest/*" element={<p>pinterest content</p>} />
    </Route>,
  );
  return render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />);
}

beforeEach(() => {
  fakeListings().getWorkspace.mockResolvedValue({
    shop_name: null,
    storage_id: "workspace-1",
  });
  fakeBackup().getBackupStatus.mockResolvedValue(HEALTHY);
  serveOrders();
});

const HEALTHY = backupsOn();
const FAILING = backupsOn({ warnings: [backupWarning("failed")] });

afterEach(() => vi.restoreAllMocks());

describe("AppShell", () => {
  it("names the shop this workspace is for", async () => {
    /* One workspace is one shop, and the difference between the test shop and
       the real one is worth seeing before an edit, not after an apply. */
    fakeListings().getWorkspace.mockResolvedValue({
      shop_name: "TakeAHikeTees",
      storage_id: "workspace-1",
    });
    renderAt("/");

    await waitFor(() => expect(screen.getByText("TakeAHikeTees")).toBeInTheDocument());
  });

  it("says nothing rather than guessing when the shop has no name yet", async () => {
    renderAt("/");
    await waitFor(() => expect(screen.getByText("dashboard content")).toBeInTheDocument());
    expect(screen.queryByText(/shop/i)).not.toBeInTheDocument();
  });

  it("says nothing, and shows no error, when the shop's name cannot be read", async () => {
    fakeListings().getWorkspace.mockResolvedValue(refusal(422, "offline"));
    renderAt("/");
    await waitFor(() => expect(screen.getByText("dashboard content")).toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/offline|shop/i)).not.toBeInTheDocument();
  });

  it("renders the nav items", () => {
    renderAt("/");
    expect(screen.getByRole("link", { name: /Dashboard/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Listings/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Mockup Templates/ })).toBeInTheDocument();
  });

  it("renders the routed page content in the main area", () => {
    renderAt("/listings");
    expect(screen.getByText("listings content")).toBeInTheDocument();
  });

  it("marks Dashboard active only at the root path", () => {
    renderAt("/listings");
    expect(screen.getByRole("link", { name: /Dashboard/ })).not.toHaveClass("nav-item--active");
    expect(screen.getByRole("link", { name: /Listings/ })).toHaveClass("nav-item--active");
  });

  it("keeps Listings active while inside the editor", () => {
    renderAt("/listings/take-a-hike");
    expect(screen.getByRole("link", { name: /Listings/ })).toHaveClass("nav-item--active");
    expect(screen.getByText("editor content")).toBeInTheDocument();
  });

  it("puts Pinterest after Orders, then Batches, the two template pages and Graphic components", () => {
    renderAt("/");
    const names = screen.getAllByRole("link").map((link) => link.textContent);
    expect(names).toEqual([
      "Dashboard",
      "Listings",
      "Orders",
      "Pinterest",
      "Batches",
      "Listing Templates",
      "Mockup Templates",
      "Graphic components",
      "Admin",
    ]);
  });

  it("counts the orders that need the seller on Orders", async () => {
    serveOrders({ needs_you: 5 });
    renderAt("/");

    const orders = screen.getByRole("link", { name: /^Orders/ });
    await waitFor(() => expect(orders).toHaveTextContent("Orders5"));
    expect(screen.getByLabelText("5 orders need you")).toBeInTheDocument();
  });

  it("keeps Orders active on an order's page", () => {
    renderAt("/orders/4271093384");
    expect(screen.getByRole("link", { name: /^Orders/ })).toHaveClass("nav-item--active");
  });

  it("keeps Listing Templates, and only it, active while naming a new one", () => {
    renderAt("/listing-templates/new");
    expect(screen.getByRole("link", { name: /Listing Templates/ })).toHaveClass("nav-item--active");
    expect(screen.getByRole("link", { name: /^Listings$/ })).not.toHaveClass("nav-item--active");
    expect(screen.getByRole("link", { name: /Mockup Templates/ })).not.toHaveClass(
      "nav-item--active",
    );
  });

  it.each(["/batches", "/batches/new", "/batches/staging/x", "/batches/x"])(
    "marks Batches, and not Listing Templates, active on %s (spec, Routes and navigation)",
    (path) => {
      renderAt(path);
      expect(screen.getByRole("link", { name: "Batches" })).toHaveClass("nav-item--active");
      expect(screen.getByRole("link", { name: /Listing Templates/ })).not.toHaveClass(
        "nav-item--active",
      );
    },
  );

  it("marks Mockup Templates active on /templates", () => {
    renderAt("/templates");
    expect(screen.getByRole("link", { name: /Mockup Templates/ })).toHaveClass("nav-item--active");
  });

  it("replaces the Setup placeholder with Admin at /admin", () => {
    /* Admin plan, PR 3: the sidebar's bottom entry opens /admin. */
    renderAt("/admin");
    const admin = screen.getByRole("link", { name: "Admin" });
    expect(admin).toHaveAttribute("href", "/admin");
    expect(admin).toHaveClass("nav-item--active");
    expect(screen.getByText("admin content")).toBeInTheDocument();
    expect(screen.queryByText("Setup")).not.toBeInTheDocument();
  });
});

/** Resolves once the provider polls fast. The fast interval is armed only
 * when its effect re-runs on the applied status, and that re-run reads the
 * status at once: a second call proves it, where the first does not. */
async function untilFastPolling(status: { mock: { calls: unknown[] } }) {
  await waitFor(() => expect(status.mock.calls.length).toBeGreaterThanOrEqual(1));
  await act(() => vi.advanceTimersByTimeAsync(FAST_POLL_MS));
  expect(status.mock.calls.length).toBeGreaterThanOrEqual(2);
}

describe("AppShell backup warning", () => {
  it("shows the warning above the page, with Open Backup, and a dot on Admin", async () => {
    fakeBackup().getBackupStatus.mockResolvedValue(FAILING);
    renderAt("/listings");

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent("Backups need attention.");
    expect(banner).toHaveTextContent("The last backup failed: disk full");
    expect(screen.getByRole("link", { name: "Open Backup" })).toHaveAttribute(
      "href",
      "/admin?section=backup",
    );
    expect(screen.getByRole("img", { name: "Backups need attention" })).toBeInTheDocument();
    expect(screen.getByText("listings content")).toBeInTheDocument();
  });

  it("keeps the dot but not the banner on Admin, which has its own warnings", async () => {
    fakeBackup().getBackupStatus.mockResolvedValue(FAILING);
    renderAt("/admin");

    expect(await screen.findByRole("img", { name: "Backups need attention" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("clears the banner when the problem does", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const status = fakeBackup().getBackupStatus.mockResolvedValue(FAILING);
      renderAt("/");
      await screen.findByRole("alert");
      status.mockResolvedValue(HEALTHY);
      await vi.advanceTimersByTimeAsync(SLOW_POLL_MS);
      await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts no poll while a read is still out, so no answer lands over a newer one", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const slow = deferred<BackupStatus>();
      const status = fakeBackup()
        .getBackupStatus.mockResolvedValue(HEALTHY)
        .mockReturnValueOnce(slow.promise);
      renderAt("/");
      await act(() => vi.advanceTimersByTimeAsync(SLOW_POLL_MS * 2));
      expect(status).toHaveBeenCalledTimes(1);

      await act(async () => slow.resolve(FAILING));

      expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
    } finally {
      vi.useRealTimers();
    }
  });

  it("polls faster while a backup runs, and stops while the tab is hidden", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    try {
      const running: BackupStatus = {
        ...HEALTHY,
        running: { operation: "backup", started_at: "2026-11-23T10:00:00Z", step: "backing_up" },
      };
      const status = fakeBackup().getBackupStatus.mockResolvedValue(running);
      renderAt("/");
      await untilFastPolling(status);
      const before = status.mock.calls.length;
      await vi.advanceTimersByTimeAsync(FAST_POLL_MS * 2);
      expect(status.mock.calls.length).toBeGreaterThanOrEqual(before + 2);

      visibility.mockReturnValue("hidden");
      act(() => void document.dispatchEvent(new Event("visibilitychange")));
      const hidden = status.mock.calls.length;
      await vi.advanceTimersByTimeAsync(SLOW_POLL_MS * 2);
      expect(status.mock.calls).toHaveLength(hidden);
    } finally {
      vi.useRealTimers();
    }
  });

  it("polls faster while a restore runs", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    try {
      const restoring: BackupStatus = {
        ...HEALTHY,
        restore: {
          snapshot_id: "b".repeat(64),
          snapshot_time: "2026-11-23T08:00:00Z",
          target: "D:/restored",
          started_at: "2026-11-23T10:00:00Z",
          outcome: "running",
          fraction: 0.1,
        },
      };
      const status = fakeBackup().getBackupStatus.mockResolvedValue(restoring);
      renderAt("/");
      await untilFastPolling(status);
      const before = status.mock.calls.length;
      await vi.advanceTimersByTimeAsync(FAST_POLL_MS * 2);
      expect(status.mock.calls.length).toBeGreaterThanOrEqual(before + 2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a page that takes the whole window", () => {
  // The sidebar goes by a rule in index.css, which jsdom doesn't load.
  it("takes the sidebar's and the gutters' room, and the search's keys", () => {
    const { container } = renderAt("/batches/spring/review/row-1");
    expect(screen.getByText("batches content")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Search/ })).toBeNull();
    expect(container.querySelector(".shell")).toHaveClass("shell--whole");
  });

  it("is only the review, not the batch it is of", () => {
    const { container } = renderAt("/batches/spring");
    expect(screen.getByRole("button", { name: /Search/ })).toBeInTheDocument();
    expect(container.querySelector(".shell")).not.toHaveClass("shell--whole");
  });
});

describe("push in the shell", () => {
  let push: FakePush | null = null;
  let stopListening: () => void = () => undefined;
  afterEach(() => {
    stopListening();
    push?.uninstall();
    push = null;
  });

  it("goes where a tapped notification opens, posted by the service worker", async () => {
    push = installPush({ permission: "granted", subscribed: true });
    stopListening = listenForPushOpens();
    renderAt("/");
    await screen.findByText("dashboard content");
    act(() => push?.message({ open: "/orders/4270000101" }));
    expect(await screen.findByText("orders content")).toBeInTheDocument();
  });

  it("goes there when the tap's message lands before the shell has mounted", async () => {
    // A tap that launches or wakes the app: the worker posts as soon as the page loads, before
    // React has rendered the shell.
    push = installPush({ permission: "granted", subscribed: true });
    stopListening = listenForPushOpens();
    push.message({ open: "/orders/4270000101" });
    renderAt("/");
    expect(await screen.findByText("orders content")).toBeInTheDocument();
  });

  it("keeps the badge equal to the needs-you count", async () => {
    push = installPush({ permission: "granted", subscribed: true });
    serveOrders({ needs_you: 4 });
    renderAt("/");
    await waitFor(() => expect(push?.setAppBadge).toHaveBeenCalledWith(4));
  });
});

describe("the phone's tab bar", () => {
  beforeEach(() => onPhone());
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the rarer pages under More, with the backup warning", async () => {
    fakeBackup().getBackupStatus.mockResolvedValue(FAILING);
    renderAt("/");

    const more = await screen.findByRole("button", { name: /More/ });
    await waitFor(() =>
      expect(within(more).getByLabelText("Backups need attention")).toBeVisible(),
    );
    fireEvent.click(more);
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: /Pinterest/ })).toHaveAttribute(
      "href",
      "/pinterest",
    );
    expect(within(menu).getByRole("menuitem", { name: /Mockups/ })).toHaveAttribute(
      "href",
      "/templates",
    );
    expect(within(menu).getByRole("menuitem", { name: /Listing templates/ })).toHaveAttribute(
      "href",
      "/listing-templates",
    );
    expect(within(menu).getByRole("menuitem", { name: /Graphic components/ })).toHaveAttribute(
      "href",
      "/graphic-components",
    );
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Admin/ }));

    expect(await screen.findByText("admin content")).toBeInTheDocument();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("goes on a page below a section, which has only Back", async () => {
    const { container } = renderAt("/listings/night-hike");
    await screen.findByText("editor content");
    expect(container.querySelector(".shell")).toHaveClass("shell--detail");
  });

  it("keeps the tab bar on Pinterest's tabs, and hides it on a pin's page", async () => {
    const { container, unmount } = renderAt("/pinterest/year");
    await screen.findByText("pinterest content");
    expect(container.querySelector(".shell")).not.toHaveClass("shell--detail");
    unmount();
    const pin = renderAt("/pinterest/pin/p1");
    await screen.findByText("pinterest content");
    expect(pin.container.querySelector(".shell")).toHaveClass("shell--detail");
  });

  it("stays on a section's own page", async () => {
    const { container } = renderAt("/listings");
    await screen.findByText("listings content");
    expect(container.querySelector(".shell")).not.toHaveClass("shell--detail");
  });
});
