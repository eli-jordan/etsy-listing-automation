import { beforeEach, expect, it, vi } from "vitest";
import type { ClientEvent } from "./report";

const event: ClientEvent = {
  kind: "interaction",
  name: "click",
  view: "a.b",
  started_at: 1,
  duration_ms: 2,
};

const beacon = vi.fn<(url: string, body: Blob) => boolean>();

/** Each test gets the module afresh: its queue is the tab's. */
const fresh = () => {
  vi.resetModules();
  return import("./report");
};

beforeEach(() => {
  vi.useFakeTimers();
  beacon.mockReset().mockReturnValue(true);
  vi.stubGlobal("navigator", { sendBeacon: beacon });
});

/** jsdom's `Blob` has no `text()`. */
const eventsIn = async (call: number) => {
  vi.useRealTimers();
  const text = await new Promise<string>((done) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.readAsText(beacon.mock.calls[call]?.[1] as Blob);
  });
  return (JSON.parse(text) as { events: ClientEvent[] }).events;
};

it("sends a few seconds' events together", async () => {
  const { report } = await fresh();
  report(event);
  report(event);
  expect(beacon).not.toHaveBeenCalled();

  vi.advanceTimersByTime(5000);
  expect(beacon).toHaveBeenCalledTimes(1);
  expect(beacon.mock.calls[0]?.[0]).toBe("/api/telemetry");

  vi.advanceTimersByTime(60_000);
  expect(beacon).toHaveBeenCalledTimes(1);
  expect(await eventsIn(0)).toEqual([event, event]);
});

it("splits a long list, and keeps what the browser won't take for the next time", async () => {
  const { report } = await fresh();
  for (let i = 0; i < 150; i++) report(event);
  beacon.mockReturnValueOnce(true).mockReturnValueOnce(false);

  vi.advanceTimersByTime(5000);
  expect(beacon).toHaveBeenCalledTimes(2);

  vi.advanceTimersByTime(5000);
  expect(beacon).toHaveBeenCalledTimes(3);
  expect(await eventsIn(2)).toHaveLength(50);
});

it("sends nothing once the server says it records nothing", async () => {
  const { report, stopReporting } = await fresh();
  report(event);
  stopReporting();
  report(event);
  vi.advanceTimersByTime(60_000);
  expect(beacon).not.toHaveBeenCalled();
});
