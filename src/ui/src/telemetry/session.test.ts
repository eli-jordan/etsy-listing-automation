import { expect, it, vi } from "vitest";
import { currentViewId, nextViewId, pendingCalls, viewFetch, viewHeader } from "./session";

it("keeps the session across page views and reloads", async () => {
  const session = currentViewId().split(".")[0];

  expect(nextViewId()).not.toBe(`${session}.`);
  expect(currentViewId().split(".")[0]).toBe(session);

  vi.resetModules();
  const reloaded = await import("./session");
  expect(reloaded.currentViewId().split(".")[0]).toBe(session);
  expect(reloaded.currentViewId()).not.toBe(currentViewId());
});

it("names the page view on a call, and counts it until it is answered", async () => {
  let answer!: (response: Response) => void;
  const fetched = vi.fn<(request: Request) => Promise<Response>>(
    () => new Promise((done) => (answer = done)),
  );
  vi.stubGlobal("fetch", fetched);

  const call = viewFetch(new Request("http://ui.test/api/listings"));
  expect(pendingCalls()).toBe(1);
  expect(fetched.mock.calls[0]?.[0].headers.get("X-Page-View")).toBe(currentViewId());
  expect(viewHeader()).toEqual({ "X-Page-View": currentViewId() });

  answer(new Response());
  await call;
  expect(pendingCalls()).toBe(0);
});

it("does without storage the browser blocks", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("blocked", "SecurityError");
  });
  vi.resetModules();
  const { currentViewId: blocked } = await import("./session");
  expect(blocked()).toMatch(/^[0-9a-f]{12}\.[0-9a-f]{12}$/);
});
