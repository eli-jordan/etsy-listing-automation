import "./requestSignal";
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { queryClient } from "../shell/query";

// Unmounts every rendered tree after each test -- without this, a component
// left mounted from a previous test keeps its debounced effects (preview
// fetches) alive, and they can fire later against mocks a subsequent test
// has already restored.
afterEach(() => {
  cleanup();
  // The editors remember their view here, and most fixtures share a listing
  // name: one test's tab must not be where the next one opens.
  sessionStorage.clear();
  queryClient.clear();
});

// Each test starts with nothing loaded, even when a component the last test unmounted asked for
// a load again on its way out.
beforeEach(() => queryClient.clear());

// jsdom doesn't implement object URLs; the calibrator creates one per
// preview PNG and revokes the previous one on every render.
globalThis.URL.createObjectURL = vi.fn(() => "blob:mock-url");
globalThis.URL.revokeObjectURL = vi.fn();

// jsdom opens no windows, and logs an error for each try; a test that asks where a button
// opens spies on this.
window.open = () => null;

// jsdom does not implement image decoding.
HTMLImageElement.prototype.decode = () => Promise.resolve();

// jsdom has no layout, so nothing scrolls; the search box keeps its highlight in
// view with this.
Element.prototype.scrollIntoView = vi.fn();

// jsdom implements neither `PointerEvent` nor pointer capture, and without
// them a synthetic pointerdown arrives with no `button` at all -- so a handler
// that (correctly) ignores anything but the primary button ignores everything,
// and the whole canvas looks inert to a test. MouseEvent already carries
// `button` and the client coordinates; the pointer identity is the only thing
// added. Capture is a no-op: there is no second target for events to be
// retargeted away from.
if (!("PointerEvent" in globalThis)) {
  class TestPointerEvent extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;

    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
      this.pointerType = init.pointerType ?? "mouse";
    }
  }
  globalThis.PointerEvent = TestPointerEvent as unknown as typeof PointerEvent;
}

const capture = Element.prototype as unknown as Record<string, unknown>;
capture.setPointerCapture ??= () => {};
capture.releasePointerCapture ??= () => {};
capture.hasPointerCapture ??= () => false;

// Node's Request takes only absolute URLs; the app's are relative to its own
// origin, as a browser resolves them. It also refuses jsdom's AbortSignal, which a
// data router passes on every navigation; no test looks at it, so it is dropped.
// Set before any test imports the client, which keeps the Request it finds.
class RelativeRequest extends Request {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    const rest = { ...init };
    delete rest.signal;
    super(typeof input === "string" ? new URL(input, "http://localhost") : input, rest);
  }
}
globalThis.Request = RelativeRequest;
