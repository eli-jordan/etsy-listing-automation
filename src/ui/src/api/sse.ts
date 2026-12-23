/**
 * A typed `text/event-stream` reader over `fetch`. Not `EventSource`: it cannot
 * send `Last-Event-ID` on its first request, which reattaching to a run this
 * page did not start needs. A dropped stream is not reopened; a reload reattaches.
 *
 * A page the browser keeps in its back/forward cache would hold its connection, and over
 * HTTP/1.1 Chrome allows six to a host: a stream lets go when its page is hidden there, and
 * resumes after the last event it read once the page is back.
 */

import { createParser, type EventSourceMessage } from "eventsource-parser";
import { viewHeader } from "../telemetry/session";

export interface EventStreamOptions<Event> {
  lastEventId?: number;
  onEvent: (event: Event) => void;
  onDone?: () => void;
  onError?: (error: unknown) => void;
}

export interface EventStreamHandle {
  close: () => void;
}

async function readFrames(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  onEvent: (message: EventSourceMessage) => void,
): Promise<void> {
  const decoder = new TextDecoder();
  const parser = createParser({ onEvent });
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    parser.feed(decoder.decode(value, { stream: true }));
  }
}

export function openEventStream<Event>(
  url: string,
  options: EventStreamOptions<Event>,
): EventStreamHandle {
  let lastEventId = options.lastEventId?.toString();
  let connection = new AbortController();

  async function read({ signal }: AbortController): Promise<void> {
    try {
      const headers = {
        ...viewHeader(),
        ...(lastEventId !== undefined && { "Last-Event-ID": lastEventId }),
      };
      const response = await fetch(url, { headers, signal });
      if (!response.ok || response.body === null)
        throw new Error(`event stream: HTTP ${response.status}`);
      await readFrames(response.body.getReader(), ({ id, data }) => {
        lastEventId = id ?? lastEventId;
        options.onEvent(JSON.parse(data) as Event);
      });
      stopWatching();
      options.onDone?.();
    } catch (error) {
      if (signal.aborted) return;
      stopWatching();
      options.onError?.(error);
    }
  }

  const letGo = () => connection.abort();
  const resume = () => {
    if (!connection.signal.aborted) return;
    connection = new AbortController();
    void read(connection);
  };
  const stopWatching = () => {
    window.removeEventListener("pagehide", letGo);
    window.removeEventListener("pageshow", resume);
  };
  window.addEventListener("pagehide", letGo);
  window.addEventListener("pageshow", resume);
  void read(connection);

  return {
    close: () => {
      stopWatching();
      connection.abort();
    },
  };
}
