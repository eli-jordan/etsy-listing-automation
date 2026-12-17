import type { createBrowserRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ClientEvent } from "./report";

type State = ReturnType<typeof createBrowserRouter>["state"];
type Entry = Record<string, unknown>;

let observers: Record<string, (entries: Entry[]) => void>;
let undelivered: Entry[];

class FakeObserver {
  static readonly supportedEntryTypes = ["resource", "longtask", "paint", "event"];
  private type = "";
  constructor(private readonly tell: (list: { getEntries: () => Entry[] }) => void) {}
  observe({ type }: { type: string }) {
    this.type = type;
    observers[type] = (entries) => this.tell({ getEntries: () => entries });
  }
  takeRecords() {
    return this.type === "resource" ? undelivered.splice(0) : [];
  }
}

function at(pathname: string, pattern: string, params: Record<string, string> = {}): State {
  const matches = [{ route: {} }, { route: { path: pattern }, params }];
  return { location: { pathname }, matches } as unknown as State;
}

const sent: ClientEvent[] = [];
let navigate: (state: State) => void;
let pageUsable: (path: string) => void;
let listening: AbortController;

/** Each test starts the module afresh, so its listeners must end with it. */
function listenOnlyForThisTest(target: Window | Document) {
  const add = target.addEventListener.bind(target);
  target.addEventListener = (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions,
  ) => add(type, listener, { ...options, signal: listening.signal });
}

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "performance", "requestAnimationFrame"],
  });
  listening = new AbortController();
  listenOnlyForThisTest(window);
  listenOnlyForThisTest(document);
  observers = {};
  undelivered = [];
  sent.length = 0;
  vi.stubGlobal("PerformanceObserver", FakeObserver);
  performance.getEntriesByType = () => [];
  vi.resetModules();
  vi.doMock("./report", () => ({ report: (e: ClientEvent) => sent.push(e), flush: vi.fn() }));
  const { startTelemetry, pageUsable: usable } = await import("./start");
  pageUsable = usable;
  startTelemetry({
    state: at("/listings", "/listings"),
    subscribe: (listener: (state: State) => void) => {
      navigate = listener;
      return () => undefined;
    },
  } as unknown as Parameters<typeof startTelemetry>[0]);
});

afterEach(() => {
  listening.abort();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function resource(changes: Entry = {}): Entry {
  return {
    name: `${location.origin}/api/files/design/secret-name/print.png`,
    initiatorType: "img",
    startTime: 10,
    requestStart: 30,
    responseStart: 130,
    responseEnd: 160,
    transferSize: 5000,
    decodedBodySize: 9000,
    serverTiming: [
      { name: "app", duration: 60, description: "" },
      { name: "trace", duration: 0, description: "ab12-1" },
    ],
    ...changes,
  };
}

/** `pageUsable` waits for nothing more; most pages here are usable as soon as they open. */
const openUsable = () => pageUsable("/listings");
const usables = () => sent.filter((event) => event.kind === "usable");
const views = () => sent.filter((event) => event.kind === "view");
const resources = () => sent.filter((event) => event.kind === "resource");

it("splits a picture's time, and carries the request's trace id but not its address", () => {
  observers.resource?.([resource()]);

  expect(resources()).toEqual([
    expect.objectContaining({
      name: "/api/files",
      trace: "ab12-1",
      duration_ms: 150,
      attributes: {
        initiator: "img",
        bytes: 5000,
        server_ms: 60,
        queued_ms: 20,
        wait_ms: 100,
        download_ms: 30,
      },
    }),
  ]);
});

it("doesn't let a network clock behind the page's make a time negative", () => {
  observers.resource?.([
    resource({ startTime: 70, requestStart: 30, responseStart: 34, responseEnd: 36 }),
  ]);
  expect(resources()[0]).toMatchObject({
    duration_ms: 6,
    attributes: { queued_ms: 0, wait_ms: 4 },
  });
});

it("counts a cached picture on the page view only: its trace id is an older request's", () => {
  openUsable();
  observers.resource?.([resource({ transferSize: 0 })]);
  vi.advanceTimersByTime(2000);

  expect(resources()).toEqual([]);
  expect(views()[0]?.attributes).toMatchObject({ resources: 1, cached: 1 });
});

it("counts once an answer two pictures share, though WebKit ends its second entry much later", () => {
  openUsable();
  picture(String(resource().name), 0);
  const shared = { transferSize: 0, decodedBodySize: 0, responseEnd: 93_000 };
  observers.resource?.([resource(), resource(shared)]);
  vi.advanceTimersByTime(2000);

  expect(resources()).toHaveLength(1);
  expect(views()[0]).toMatchObject({
    duration_ms: 160,
    attributes: { settled: true, resources: 2, cached: 1 },
  });
});

it("leaves its own reports out", () => {
  observers.resource?.([
    resource({ initiatorType: "beacon" }),
    resource({ name: `${location.origin}/api/telemetry` }),
  ]);
  expect(resources()).toEqual([]);
});

it("names another site's resource by its host, without the phases it hides", () => {
  observers.resource?.([
    resource({ name: "https://fonts.test/a/b.woff2", requestStart: 0, serverTiming: undefined }),
  ]);
  expect(resources()[0]).toMatchObject({ name: "fonts.test", trace: null });
  expect(resources()[0]?.attributes).not.toHaveProperty("wait_ms");
});

/** A picture on the page, on the screen or below it. */
function picture(src: string, top: number) {
  const image = document.createElement("img");
  Object.defineProperty(image, "currentSrc", { value: src });
  image.getBoundingClientRect = () => ({ top, bottom: top + 50, width: 50 }) as DOMRect;
  document.body.append(image);
  return image;
}

it("calls a page ready when its last load finished, once things are quiet", () => {
  openUsable();
  observers.paint?.([{ name: "first-contentful-paint", startTime: 90.4 }]);
  observers.longtask?.([{ startTime: 20, duration: 70 }]);
  observers.resource?.([resource({ initiatorType: "fetch", responseEnd: 900 })]);
  vi.advanceTimersByTime(1250);
  expect(views()).toEqual([]);

  vi.advanceTimersByTime(500);
  expect(views()).toEqual([
    expect.objectContaining({
      name: "/listings",
      duration_ms: 900,
      attributes: expect.objectContaining({
        settled: true,
        initial: true,
        long_tasks_ms: 70,
        fcp_ms: 90,
      }) as unknown,
    }),
  ]);
});

it("is ready without the pictures nobody is waiting for", async () => {
  openUsable();
  const { backgroundFetch } = await import("./session");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response()));
  const [shown, below, later] = ["/shown", "/below", "/later"].map(
    (path) => location.origin + path,
  );
  picture(shown ?? "", 0);
  picture(below ?? "", 5000);
  await backgroundFetch("/later", {});
  observers.resource?.([
    resource({ name: shown, responseEnd: 300 }),
    resource({ name: below, responseEnd: 600 }),
    resource({ name: later, initiatorType: "fetch", responseEnd: 700 }),
  ]);
  vi.advanceTimersByTime(2000);

  expect(views()[0]).toMatchObject({ duration_ms: 300, attributes: { resources: 3 } });
});

it("counts a load it saw running, though told of its end only after the page was quiet", () => {
  openUsable();
  const slow = picture("", 0);
  const complete = vi.spyOn(slow, "complete", "get").mockReturnValue(false);
  vi.advanceTimersByTime(3000);
  complete.mockReturnValue(true);
  vi.advanceTimersByTime(1000);

  expect(views()[0]?.duration_ms).toBe(3000);
});

it("waits for a visible picture, but gives up after half a minute", () => {
  openUsable();
  Object.defineProperty(picture("", 0), "complete", { value: false });

  vi.advanceTimersByTime(29_000);
  expect(views()).toEqual([]);
  vi.advanceTimersByTime(1500);
  expect(views()[0]?.attributes).toMatchObject({ settled: false });
});

it("starts a page view for each page, and gives a late entry to the page it started on", () => {
  vi.advanceTimersByTime(200);
  navigate(at("/listings/demo", "/listings/:name", { name: "demo" }));
  navigate(at("/listings/demo", "/listings/:name", { name: "demo" }));
  pageUsable("/listings/demo");
  vi.advanceTimersByTime(2000);
  observers.resource?.([resource({ startTime: 150 }), resource({ startTime: 250 })]);

  expect(views().map(({ name, attributes }) => [name, attributes?.settled])).toEqual([
    ["/listings", false],
    ["/listings/:name", true],
  ]);
  expect(views()[1]?.attributes).toMatchObject({ subject: "demo", initial: false });
  expect(resources().map((event) => event.view)).toEqual(views().map((event) => event.view));
});

it("reports one slow press by its slowest event", () => {
  const button = document.createElement("button");
  button.className = "btn btn-primary wide";
  const label = button.appendChild(document.createElement("span"));
  const press = { interactionId: 7, startTime: 5, processingStart: 15, processingEnd: 95 };
  observers.event?.([
    { ...press, name: "pointerup", duration: 120, target: label },
    { ...press, name: "click", duration: 200, target: label },
    { ...press, name: "mouseover", duration: 300, target: label, interactionId: 0 },
  ]);

  expect(sent).toEqual([
    expect.objectContaining({
      kind: "interaction",
      name: "click",
      duration_ms: 200,
      attributes: {
        page: "/listings",
        target: "button.btn.btn-primary",
        delay_ms: 10,
        processing_ms: 80,
      },
    }),
  ]);
});

it("sends what it has when the page is left", () => {
  undelivered = [resource()];
  window.dispatchEvent(new Event("pagehide"));

  expect(resources()).toHaveLength(1);
  expect(views()[0]?.attributes).toMatchObject({ settled: false, resources: 1 });
});

/** The app goes to the background, or comes back. */
function hide(hidden: boolean) {
  vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
  document.dispatchEvent(new Event("visibilitychange"));
}

it("sends what it knows of a page as the app is hidden, which may be its last word", () => {
  vi.advanceTimersByTime(300);
  hide(true);

  expect(views()).toEqual([
    expect.objectContaining({
      duration_ms: 300,
      attributes: expect.objectContaining({ settled: false, hidden: true }) as unknown,
    }),
  ]);
});

it("times a return to the app until the newer data has loaded", () => {
  openUsable();
  vi.advanceTimersByTime(2000);
  hide(true);
  vi.advanceTimersByTime(60_000);
  hide(false);
  observers.resource?.([
    resource({ initiatorType: "fetch", startTime: 62_010, responseEnd: 62_900 }),
  ]);
  vi.advanceTimersByTime(2000);

  expect(views().map(({ duration_ms, attributes }) => [duration_ms, attributes?.resumed])).toEqual([
    [16, false],
    [900, true],
  ]);
  expect(views()[1]).toMatchObject({ name: "/listings", attributes: { settled: true } });
  expect(resources()[0]?.view).toBe(views()[1]?.view);
  expect(usables()).toHaveLength(1);
});

it("still waits for the content of a page that was hidden before it had any", () => {
  hide(true);
  hide(false);
  vi.advanceTimersByTime(3000);
  expect(views()).toHaveLength(1);
  openUsable();
  vi.advanceTimersByTime(1000);

  expect(usables()).toHaveLength(1);
  expect(views()[1]).toMatchObject({ duration_ms: 3000, attributes: { resumed: true } });
});

it("isn't ready before it is usable, however quiet it is", () => {
  vi.advanceTimersByTime(5000);
  expect(views()).toEqual([]);

  openUsable();
  vi.advanceTimersByTime(1000);
  expect(views()[0]).toMatchObject({ duration_ms: 5000, attributes: { settled: true } });
});

it("doesn't take the time a busy browser could start nothing in for quiet", () => {
  openUsable();
  const now = vi.spyOn(performance, "now").mockReturnValue(900);
  vi.advanceTimersByTime(250);
  now.mockRestore();
  expect(views()).toEqual([]);
});

it("times a lazy picture WebKit hides from its load, and names its address to the server", () => {
  openUsable();
  const src = `${location.origin}/api/files/designs/shop/print.png?thumbnail=true`;
  const image = picture(src, 0);
  const hidden = { name: src, responseStart: 0, transferSize: 0, decodedBodySize: 0 };
  observers.resource?.([resource({ ...hidden, startTime: 10, requestStart: 10, responseEnd: 11 })]);
  expect(resources()).toEqual([]);

  const complete = vi.spyOn(image, "complete", "get").mockReturnValue(false);
  vi.advanceTimersByTime(1310);
  complete.mockReturnValue(true);
  image.dispatchEvent(new Event("load"));
  vi.advanceTimersByTime(1000);

  expect(resources()).toEqual([
    expect.objectContaining({
      name: "/api/files",
      duration_ms: 1300,
      address: "/api/files/designs/shop/print.png?thumbnail=true",
      attributes: { initiator: "img" },
    }),
  ]);
  expect(views()[0]).toMatchObject({ duration_ms: 1310, attributes: { resources: 1 } });
});

it("times such a picture from a load it was told of first, and forgets one that failed", () => {
  const src = `${location.origin}/api/files/a.png`;
  const image = picture(src, 0);
  const hidden = { name: src, responseStart: 0, transferSize: 0, decodedBodySize: 0 };
  vi.advanceTimersByTime(200);
  image.dispatchEvent(new Event("load"));
  observers.resource?.([resource({ ...hidden, startTime: 50, requestStart: 50 })]);
  observers.resource?.([resource({ ...hidden, startTime: 300, requestStart: 300 })]);
  image.dispatchEvent(new Event("error"));
  image.dispatchEvent(new Event("load"));

  expect(resources().map((event) => event.duration_ms)).toEqual([150]);
});

it("leaves the server to find what WebKit gives no answer time for: its trace id can be old", () => {
  observers.resource?.([resource({ responseStart: 0, transferSize: 300 })]);
  expect(resources()[0]).toMatchObject({ address: "/api/files/design/secret-name/print.png" });
  expect(resources()[0]).not.toHaveProperty("trace");
  expect(resources()[0]?.attributes).toEqual({
    initiator: "img",
    bytes: 300,
    server_ms: null,
    queued_ms: 20,
  });
});

it("reports a page usable once, the first time, apart from when it is ready", () => {
  vi.advanceTimersByTime(400);
  pageUsable("/listings");
  vi.advanceTimersByTime(2000);
  pageUsable("/listings");

  expect(usables()).toEqual([
    expect.objectContaining({
      name: "/listings",
      view: views()[0]?.view,
      duration_ms: 400,
      attributes: { hidden: false },
    }),
  ]);
});

it("times a page usable from its own opening, even after it was given up on", () => {
  vi.advanceTimersByTime(700);
  navigate(at("/listings/demo", "/listings/:name", { name: "demo" }));
  vi.advanceTimersByTime(31_000);
  pageUsable("/listings/demo");

  expect(views().at(-1)?.attributes).toMatchObject({ settled: false });
  expect(usables()).toEqual([
    expect.objectContaining({ name: "/listings/:name", duration_ms: 31_000 }),
  ]);
});

it("doesn't take the page being left for the one just opened", () => {
  navigate(at("/orders", "/orders"));
  pageUsable("/listings");
  expect(usables()).toEqual([]);
});

it("says when a page was in the background before it was usable", () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  pageUsable("/listings");

  expect(usables()[0]?.attributes).toEqual({ hidden: true });
});
