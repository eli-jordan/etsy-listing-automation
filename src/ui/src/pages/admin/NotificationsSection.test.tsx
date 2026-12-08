import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as pushApi from "../../api/push";
import * as api from "../../api/workspaceSettings";
import type { WorkspaceSettings } from "../../api/workspaceSettings";
import { CUSTOM_DESIGNS_FIELDS, NOTIFICATIONS } from "../../test/customDesigns";
import { device, type FakePush, installPush } from "../../test/push";
import { SettingsPanel } from "./SettingsPanel";

// Admin → Notifications (interactions, *Admin → Notifications*): the state of this device at
// the top, then the switches, the roll-up time and the devices, on every device.

const settings = (over: Partial<WorkspaceSettings> = {}): WorkspaceSettings => ({
  revision: "s1",
  template_positions: { scale: { min: 0.8, max: 1.1 }, offset: 0.1, rotation: 15 },
  concurrency: 1,
  providers: [],
  weights: {
    reviews: 30,
    favourites_per_day: 30,
    search_rank: 20,
    views_per_day: 10,
    shop_sales: 5,
    shop_rating: 5,
  },
  default_weights: {
    reviews: 30,
    favourites_per_day: 30,
    search_rank: 20,
    views_per_day: 10,
    shop_sales: 5,
    shop_rating: 5,
  },
  step_limit_minutes: 5,
  run_limit_minutes: 20,
  ...CUSTOM_DESIGNS_FIELDS,
  ...over,
});

let push: FakePush | null = null;
const install = (options?: Parameters<typeof installPush>[0]) => {
  push = installPush(options);
  return push;
};

beforeEach(() => {
  vi.spyOn(api, "getModelCatalogs").mockResolvedValue({ cache_seconds: 1800, providers: {} });
  vi.spyOn(api, "getSettings").mockResolvedValue(settings());
  vi.spyOn(api, "saveSettings").mockResolvedValue({ kind: "saved", settings: settings() });
  vi.spyOn(pushApi, "getPush").mockResolvedValue({ public_key: "BKey", devices: [] });
  vi.spyOn(pushApi, "lookupDevice").mockResolvedValue(device());
  vi.spyOn(pushApi, "addDevice").mockResolvedValue(device());
  vi.spyOn(pushApi, "removeDevice").mockResolvedValue();
  vi.spyOn(pushApi, "sendTest").mockResolvedValue({
    ok: true,
    status: 201,
    gone: false,
    reason: "",
  });
});
afterEach(() => {
  push?.uninstall();
  push = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function section() {
  render(<SettingsPanel section="notifications" />);
  return screen.findByRole("region", { name: "Notifications" });
}

describe("the top of the section, by device", () => {
  it("on the desktop says notifications go to iPhones, with no buttons", async () => {
    install({ where: "desktop" });
    const panel = await section();
    expect(
      within(panel).getByText(
        "Notifications go to iPhones. Turn them on from the Listings app on your iPhone's Home Screen.",
      ),
    ).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: /Turn on|Send a test/ })).toBeNull();
  });

  it("in iPhone Safari says to add the app to the Home Screen", async () => {
    install({ where: "iphone-safari" });
    const panel = await section();
    expect(
      within(panel).getByText(
        "Add Listings to your Home Screen to get notifications: Share → Add to Home Screen, then open it from there.",
      ),
    ).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: /Turn on/ })).toBeNull();
  });

  it("off: turning on asks, subscribes, saves and shows on", async () => {
    const fake = install();
    const panel = await section();
    expect(await within(panel).findByText("Off on this iPhone")).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Turn on notifications" }));
    expect(fake.requestPermission).toHaveBeenCalled();
    expect(await within(panel).findByText("On for this iPhone")).toBeInTheDocument();
    expect(pushApi.addDevice).toHaveBeenCalled();
  });

  it("a refused permission shows the blocked steps", async () => {
    const fake = install();
    fake.answer = "denied";
    const panel = await section();
    fireEvent.click(await within(panel).findByRole("button", { name: "Turn on notifications" }));
    expect(
      await within(panel).findByText(
        "Notifications are blocked for Listings on this iPhone, and only Settings can allow them now.",
      ),
    ).toBeInTheDocument();
    expect(within(panel).getByText("Tap Notifications, then Listings")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Check again" })).toBeInTheDocument();
  });

  it("a failed save says why above the button, which stays", async () => {
    install();
    vi.mocked(pushApi.addDevice).mockRejectedValue(new Error("not an https origin"));
    const panel = await section();
    fireEvent.click(await within(panel).findByRole("button", { name: "Turn on notifications" }));
    expect(
      await within(panel).findByText("Couldn't turn on notifications: not an https origin"),
    ).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Turn on notifications" })).toBeEnabled();
  });

  it("on: turning off needs no confirmation and shows off", async () => {
    install({ permission: "granted", subscribed: true });
    const panel = await section();
    fireEvent.click(await within(panel).findByRole("button", { name: "Turn off on this iPhone" }));
    expect(await within(panel).findByText("Off on this iPhone")).toBeInTheDocument();
    expect(pushApi.removeDevice).toHaveBeenCalledWith("d1");
  });

  it("on: Send a test shows Sent for 3 seconds", async () => {
    install({ permission: "granted", subscribed: true });
    const panel = await section();
    const button = await within(panel).findByRole("button", { name: "Send a test" });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(button);
    expect(await within(panel).findByRole("button", { name: "Sent" })).toBeInTheDocument();
    expect(pushApi.sendTest).toHaveBeenCalledWith("d1");
    act(() => vi.advanceTimersByTime(3000));
    expect(within(panel).getByRole("button", { name: "Send a test" })).toBeInTheDocument();
  });

  it("on: a refused test gives Apple's reason", async () => {
    install({ permission: "granted", subscribed: true });
    vi.mocked(pushApi.sendTest).mockResolvedValue({
      ok: false,
      status: 403,
      gone: false,
      reason: "BadJwtToken",
    });
    const panel = await section();
    fireEvent.click(await within(panel).findByRole("button", { name: "Send a test" }));
    expect(await within(panel).findByText("The test didn't go: BadJwtToken")).toBeInTheDocument();
  });
});

describe("what to be notified about", () => {
  it("saves a switch when it is flipped", async () => {
    install({ where: "desktop" });
    const panel = await section();
    const follow = within(panel).getByRole("switch", { name: "Follow-ups due" });
    expect(follow).toHaveAttribute("aria-checked", "true");
    fireEvent.click(follow);
    expect(follow).toHaveAttribute("aria-checked", "false");
    await waitFor(() =>
      expect(api.saveSettings).toHaveBeenCalledWith("s1", {
        notifications: { follow_ups: false },
      }),
    );
  });

  it("saves the roll-up time when the field is left, and disables it with the roll-up off", async () => {
    install({ where: "desktop" });
    vi.mocked(api.getSettings).mockResolvedValue(
      settings({ notifications: { ...NOTIFICATIONS, rollup: false } }),
    );
    const panel = await section();
    const time = within(panel).getByLabelText("Roll-up time");
    expect(time).toBeDisabled();
    fireEvent.click(within(panel).getByRole("switch", { name: "Morning roll-up" }));
    expect(time).toBeEnabled();
    fireEvent.change(time, { target: { value: "07:30" } });
    fireEvent.blur(time);
    // One save per key: the switch and the time go together.
    await waitFor(() =>
      expect(api.saveSettings).toHaveBeenLastCalledWith("s1", {
        notifications: { rollup: true, rollup_time: "07:30" },
      }),
    );
  });
});

describe("the devices", () => {
  it("lists them newest first; this one has no Remove", async () => {
    install({ permission: "granted", subscribed: true });
    vi.mocked(pushApi.getPush).mockResolvedValue({
      public_key: "BKey",
      devices: [
        device({
          id: "old",
          created_at: "2026-11-12T09:00:00Z",
          last_reached_at: "2026-11-30T08:00:00Z",
        }),
        device({ id: "d1", created_at: "2026-12-08T09:00:00Z" }),
      ],
    });
    const panel = await section();
    const [mine, other] = await within(panel).findAllByTestId("push-device");
    expect(mine).toHaveTextContent("This iPhone");
    expect(within(mine as HTMLElement).queryByRole("button", { name: "Remove" })).toBeNull();
    expect(other).toHaveTextContent("Turned on November 12 · last reached November 30");
  });

  it("says when no iPhone has them on", async () => {
    install({ where: "desktop" });
    const panel = await section();
    expect(
      await within(panel).findByText("No iPhone has notifications on yet."),
    ).toBeInTheDocument();
  });

  it("removes another device after confirming", async () => {
    install({ where: "desktop" });
    vi.mocked(pushApi.getPush).mockResolvedValue({
      public_key: "BKey",
      devices: [device({ id: "old" })],
    });
    const panel = await section();
    fireEvent.click(await within(panel).findByRole("button", { name: "Remove" }));
    const dialog = screen.getByRole("dialog", { name: "Stop notifications on this iPhone?" });
    expect(dialog).toHaveTextContent("It can turn them on again from its Home Screen app.");
    expect(pushApi.removeDevice).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(pushApi.removeDevice).toHaveBeenCalledWith("old"));
    expect(
      await within(panel).findByText("No iPhone has notifications on yet."),
    ).toBeInTheDocument();
  });
});
