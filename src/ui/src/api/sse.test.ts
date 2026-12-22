import { afterEach, describe, expect, it, vi } from "vitest";
import { viewHeader } from "../telemetry/session";
import { type EventStreamHandle, type EventStreamOptions, openEventStream } from "./sse";

/** A response body the test writes chunk by chunk, then ends. */
function streamed() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start: (c) => {
      controller = c;
    },
  });
  return {
    response: new Response(body, { status: 200 }),
    write: (text: string) => controller.enqueue(encoder.encode(text)),
    end: () => controller.close(),
    fail: (why: unknown) => controller.error(why),
  };
}
type Streamed = ReturnType<typeof streamed>;

const frame = (n: number) => `id: ${n}\nevent: step\ndata: {"n":${n}}\n\n`;

async function settled() {
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

const opened: EventStreamHandle[] = [];

/** A stream the test needn't close: an open one follows the window's page events. */
function open(options: EventStreamOptions<unknown>): EventStreamHandle {
  const stream = openEventStream("/api/runs/1/events", options);
  opened.push(stream);
  return stream;
}

afterEach(() => {
  for (const stream of opened.splice(0)) stream.close();
  vi.unstubAllGlobals();
});

describe("openEventStream", () => {
  it("delivers a frame split across chunks only once it is whole", async () => {
    const body = streamed();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => body.response),
    );
    const onEvent = vi.fn();
    open({ onEvent });

    const whole = frame(1) + frame(2);
    body.write(whole.slice(0, 20));
    await settled();
    expect(onEvent).not.toHaveBeenCalled();

    body.write(whole.slice(20, frame(1).length + 5));
    await settled();
    expect(onEvent.mock.calls).toEqual([[{ n: 1 }]]);

    body.write(whole.slice(frame(1).length + 5));
    await settled();
    expect(onEvent.mock.calls).toEqual([[{ n: 1 }], [{ n: 2 }]]);
  });

  it("reports the end of the run as done, not as an error", async () => {
    const body = streamed();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => body.response),
    );
    const onDone = vi.fn();
    const onError = vi.fn();
    open({ onEvent: vi.fn(), onDone, onError });

    body.write(frame(1));
    body.end();
    await settled();

    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it("reports a refused request as an error, not as done", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("gone", { status: 404 })),
    );
    const onDone = vi.fn();
    const onError = vi.fn();
    open({ onEvent: vi.fn(), onDone, onError });
    await settled();

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("asks to resume after the last event seen", async () => {
    const fetch = vi.fn(async () => streamed().response);
    vi.stubGlobal("fetch", fetch);
    open({ onEvent: vi.fn(), lastEventId: 7 });

    expect(fetch).toHaveBeenCalledWith(
      "/api/runs/1/events",
      expect.objectContaining({ headers: { ...viewHeader(), "Last-Event-ID": "7" } }),
    );
  });

  it("can be closed twice, and after the stream has finished, without an error", async () => {
    const body = streamed();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => body.response),
    );
    const onError = vi.fn();
    const stream = open({ onEvent: vi.fn(), onError });

    body.end();
    await settled();
    stream.close();
    stream.close();
    await settled();

    expect(onError).not.toHaveBeenCalled();
  });

  describe("while the browser holds the page in its back/forward cache", () => {
    /** Each request the stream made, with the connection's signal and body. */
    function connections() {
      const made: { lastEventId: string | undefined; signal: AbortSignal; body: Streamed }[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: string, init: RequestInit) => {
          const body = streamed();
          const signal = init.signal as AbortSignal;
          signal.addEventListener("abort", () => body.fail(signal.reason));
          const headers = init.headers as Record<string, string>;
          made.push({ lastEventId: headers["Last-Event-ID"], signal, body });
          return body.response;
        }),
      );
      return made;
    }
    const leave = () => window.dispatchEvent(new Event("pagehide"));
    const comeBack = () => window.dispatchEvent(new Event("pageshow"));

    it("gives its connection up, and resumes after the last event once the page is back", async () => {
      const made = connections();
      const options = { onEvent: vi.fn(), onDone: vi.fn(), onError: vi.fn() };
      open({ ...options, lastEventId: 3 });
      await settled();
      made[0]?.body.write(frame(4));
      await settled();

      leave();
      await settled();
      expect(made[0]?.signal.aborted).toBe(true);
      expect(made).toHaveLength(1);

      comeBack();
      await settled();
      expect(made.map((c) => c.lastEventId)).toEqual(["3", "4"]);
      made[1]?.body.write(frame(5));
      await settled();

      expect(options.onEvent.mock.calls).toEqual([[{ n: 4 }], [{ n: 5 }]]);
      expect(options.onDone).not.toHaveBeenCalled();
      expect(options.onError).not.toHaveBeenCalled();
    });

    it("keeps the connection it has when the page shows for the first time", async () => {
      const made = connections();
      open({ onEvent: vi.fn() });
      comeBack();
      await settled();
      expect(made).toHaveLength(1);
    });

    it.each(["closed", "finished"])("stays shut once %s", async (how) => {
      const made = connections();
      const stream = open({ onEvent: vi.fn() });
      await settled();
      if (how === "closed") stream.close();
      else made[0]?.body.end();
      await settled();

      leave();
      comeBack();
      await settled();
      expect(made).toHaveLength(1);
    });
  });
});
