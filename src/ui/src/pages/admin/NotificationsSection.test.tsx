import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../api/workspaceSettings";
import { loadAppConfig } from "../../api/appConfig";
import type { WorkspaceSettings } from "../../api/workspaceSettings";
import { NOTIFICATIONS } from "../../test/customDesigns";
import { fakeApi, refusal } from "../../test/api";
import { device, type FakePush, installPush, pushServer } from "../../test/push";
import { serveSettings, workspaceSettings } from "../../test/settings";
import { SettingsPanel } from "./SettingsPanel";

// Admin → Notifications (interactions, *Admin → Notifications*): the state of this device at
// the top, then the switches, the roll-up time and the devices, on every device.

const settings = (over: Partial<WorkspaceSettings> = {}) =>
  workspaceSettings({ providers: [], ...over });

let push: FakePush | null = null;
const install = (options?: Parameters<typeof installPush>[0]) => {
  push = installPush(options);
  return push;
};

beforeEach(() => {
  serveSettings(settings());
  vi.spyOn(api, "saveSettings").mockResolvedValue({ kind: "saved", settings: settings() });
  pushServer().getPush.mockResolvedValue({ public_key: "BKey", devices: [] });
  pushServer().lookupDevice.mockResolvedValue(device());
  pushServer().addDevice.mockResolvedValue(device());
  pushServer().removeDevice.mockResolvedValue(undefined);
  pushServer().sendTest.mockResolvedValue({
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
  it("in a desktop browser tab says to install the app, with no buttons", async () => {
    install({ where: "desktop" });
    const panel = await section();
    expect(
      within(panel).getByText(
        "Notifications go to the installed Listings app. Install it from your browser (the install icon in Chrome's address bar), or add it to an iPhone's Home Screen, then turn them on from there.",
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
    expect(pushServer().addDevice).toHaveBeenCalled();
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

  it("in a Mac's installed app speaks of this Mac and names it so on the server", async () => {
    install({ where: "mac-app" });
    const panel = await section();
    expect(await within(panel).findByText("Off on this Mac")).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Turn on notifications" }));
    expect(await within(panel).findByText("On for this Mac")).toBeInTheDocument();
    expect(pushServer().addDevice).toHaveBeenCalledWith(expect.anything(), "Mac");
    expect(
      within(panel).getByText(
        "Nothing showing up? Turn on Google Chrome in System Settings → Notifications, and check Focus is off.",
      ),
    ).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Turn off on this Mac" })).toBeInTheDocument();
    expect(within(panel).queryByText(/iPhone/)).toBeNull();
  });

  it("blocked in a Mac's installed app shows the browser's steps, not the iPhone's", async () => {
    install({ where: "mac-app", permission: "denied" });
    const panel = await section();
    expect(
      await within(panel).findByText(
        "Notifications are blocked for Listings in this browser, and only its settings can allow them now.",
      ),
    ).toBeInTheDocument();
    expect(
      within(panel).getByText("Under Not allowed, find this site and change it to Allow"),
    ).toBeInTheDocument();
    expect(within(panel).queryByText("Tap Notifications, then Listings")).toBeNull();
  });

  it("a failed save says why above the button, which stays", async () => {
    install();
    pushServer().addDevice.mockResolvedValue(refusal(422, "not an https origin"));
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
    expect(pushServer().removeDevice).toHaveBeenCalledWith("d1");
  });

  it("on, in a buyer simulator: sample notifications of each kind, folded away", async () => {
    fakeApi().on("GET", "/api/app-config", () => ({
      etsy_url: "http://localhost:8100",
      simulator: true,
      telemetry: false,
    }));
    await loadAppConfig();
    install({ where: "mac-app", permission: "granted", subscribed: true });
    const panel = await section();
    const samples = (await within(panel).findByText("Sample notifications")).closest("details");
    expect(samples).not.toBeNull();
    expect(samples).not.toHaveAttribute("open");
    fireEvent.click(
      within(samples as HTMLElement).getByRole("button", { name: "⏰ Ship-by at risk" }),
    );
    await waitFor(() => expect(pushServer().sendSample).toHaveBeenCalledWith("d1", "ship_by_risk"));
    expect(await within(panel).findByRole("button", { name: "Sent" })).toBeInTheDocument();
  });

  it("on, outside a simulator: no sample notifications", async () => {
    fakeApi().on("GET", "/api/app-config", () => ({
      etsy_url: "https://www.etsy.com",
      simulator: false,
      telemetry: false,
    }));
    await loadAppConfig();
    install({ permission: "granted", subscribed: true });
    const panel = await section();
    await within(panel).findByRole("button", { name: "Send a test" });
    expect(within(panel).queryByText("Sample notifications")).toBeNull();
  });

  it("on: Send a test shows Sent for 3 seconds", async () => {
    install({ permission: "granted", subscribed: true });
    const panel = await section();
    const button = await within(panel).findByRole("button", { name: "Send a test" });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(button);
    expect(await within(panel).findByRole("button", { name: "Sent" })).toBeInTheDocument();
    expect(pushServer().sendTest).toHaveBeenCalledWith("d1");
    act(() => vi.advanceTimersByTime(3000));
    expect(within(panel).getByRole("button", { name: "Send a test" })).toBeInTheDocument();
  });

  it("on: a refused test gives Apple's reason", async () => {
    install({ permission: "granted", subscribed: true });
    pushServer().sendTest.mockResolvedValue({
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

  it("has a Pinterest switch for next week's pins", async () => {
    install({ where: "desktop" });
    const panel = await section();
    fireEvent.click(within(panel).getByRole("switch", { name: "Pinterest pins" }));
    await waitFor(() =>
      expect(api.saveSettings).toHaveBeenCalledWith("s1", {
        notifications: { pinterest: false },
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
    // Each field saves only its own leaf; the server merges it into the section.
    await waitFor(() =>
      expect(api.saveSettings).toHaveBeenLastCalledWith("s1", {
        notifications: { rollup_time: "07:30" },
      }),
    );
  });
});

describe("the devices", () => {
  it("lists them newest first; this one has no Remove", async () => {
    install({ permission: "granted", subscribed: true });
    pushServer().getPush.mockResolvedValue({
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

  it("says when no device has them on", async () => {
    install({ where: "desktop" });
    const panel = await section();
    expect(
      await within(panel).findByText("No device has notifications on yet."),
    ).toBeInTheDocument();
  });

  it("removes another device after confirming", async () => {
    install({ where: "desktop" });
    pushServer().getPush.mockResolvedValue({
      public_key: "BKey",
      devices: [device({ id: "old" })],
    });
    const panel = await section();
    fireEvent.click(await within(panel).findByRole("button", { name: "Remove" }));
    const dialog = screen.getByRole("dialog", { name: "Stop notifications on this iPhone?" });
    expect(dialog).toHaveTextContent("It can turn them on again from its Listings app.");
    expect(pushServer().removeDevice).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(pushServer().removeDevice).toHaveBeenCalledWith("old"));
    expect(
      await within(panel).findByText("No device has notifications on yet."),
    ).toBeInTheDocument();
  });
});
