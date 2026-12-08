import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import * as pushApi from "../api/push";
import { device, type FakePush, installPush } from "../test/push";
import { TurnOnCard } from "./TurnOnCard";

// The Dashboard's one-time card (interactions, *The one-time card*).

let push: FakePush | null = null;
const install = (options?: Parameters<typeof installPush>[0]) => {
  push = installPush(options);
  return push;
};

function Admin() {
  return <p>admin at {useLocation().search}</p>;
}

function renderCard() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route path="/" element={<TurnOnCard />} />
        <Route path="/admin" element={<Admin />} />
      </Routes>
    </MemoryRouter>,
  );
}

const TITLE = "Know when an order needs you";

/** Lets the subscription check and the lookup finish. */
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

beforeEach(() => {
  vi.spyOn(pushApi, "getPush").mockResolvedValue({ public_key: "BKey", devices: [] });
  vi.spyOn(pushApi, "lookupDevice").mockResolvedValue(null);
  vi.spyOn(pushApi, "addDevice").mockResolvedValue(device());
});
afterEach(() => {
  push?.uninstall();
  push = null;
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("shows only when", () => {
  it("this is the Home Screen app, with push, not subscribed and not dismissed", async () => {
    install();
    renderCard();
    expect(await screen.findByRole("heading", { name: TITLE })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Turn on notifications" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Not now" })).toBeInTheDocument();
  });

  it.each([
    ["outside the Home Screen app", { where: "iphone-safari" as const }],
    ["on the desktop", { where: "desktop" as const }],
    ["in a Home Screen app without push", { withPush: false }],
    ["once this device is subscribed", { permission: "granted" as const, subscribed: true }],
    ["once permission is denied", { permission: "denied" as const }],
  ])("not %s", async (_case, options) => {
    install(options);
    vi.mocked(pushApi.lookupDevice).mockResolvedValue(device());
    renderCard();
    await settle();
    expect(screen.queryByRole("heading", { name: TITLE })).toBeNull();
  });

  it("not once dismissed on this device", async () => {
    install();
    const first = renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("heading", { name: TITLE })).toBeNull();
    first.unmount();
    renderCard();
    await settle();
    expect(screen.queryByRole("heading", { name: TITLE })).toBeNull();
  });
});

it("still shows when the dismissal can't be stored", async () => {
  install();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
  expect(screen.queryByRole("heading", { name: TITLE })).toBeNull();
});

it("Turn on notifications subscribes and opens Admin → Notifications", async () => {
  const fake = install();
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Turn on notifications" }));
  expect(fake.requestPermission).toHaveBeenCalled();
  expect(await screen.findByText("admin at ?section=notifications")).toBeInTheDocument();
  expect(pushApi.addDevice).toHaveBeenCalled();
});
