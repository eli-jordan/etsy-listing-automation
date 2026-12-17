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
let listening: AbortController;

/** Each test starts the module afresh, so its listeners must end with it. */
function listenOnlyForThisTest(target: Window | Document) {
  const add = target.addEventListener.bind(target);
  target.addEventListener = (type: string, listener: EventListenerOrEventListenerObject) =>
    add(type, listener, { signal: listening.signal });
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
  const { startTelemetry } = await import("./start");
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
  observers.resource?.([resource({ transferSize: 0 })]);
  vi.advanceTimersByTime(2000);

  expect(resources()).toEqual([]);
  expect(views()[0]?.attributes).toMatchObject({ resources: 1, cached: 1 });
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
  const slow = picture("", 0);
  const complete = vi.spyOn(slow, "complete", "get").mockReturnValue(false);
  vi.advanceTimersByTime(3000);
  complete.mockReturnValue(true);
  vi.advanceTimersByTime(1000);

  expect(views()[0]?.duration_ms).toBe(3000);
});

it("waits for a visible picture, but gives up after half a minute", () => {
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

it("marks a page that was in the background while it loaded", () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  vi.advanceTimersByTime(2000);

  expect(views()[0]?.attributes).toMatchObject({ hidden: true });
});
