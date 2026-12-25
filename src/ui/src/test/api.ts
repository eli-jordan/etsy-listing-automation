import { onTestFinished } from "vitest";
import type { paths } from "../api/schema";

/** A canned client answer, for `vi.spyOn(client, "POST").mockResolvedValue(...)` where a
 * test must read the request itself, such as a `FormData` jsdom cannot send. */
export function answer(status: number, data?: unknown, error?: unknown): never {
  return { data, error, response: new Response(null, { status }) } as never;
}

/** A 200 answer carrying `data`. */
export const ok = (data: unknown): never => answer(200, data);

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** The server refusing with `detail`, the one error body. */
export function refusal(status: number, detail: string): Response {
  return Response.json({ detail }, { status });
}

/** Gives every answer the fake server has sent a few real ticks to reach the code that asked,
 * for a test that checks a late answer changed nothing. */
export async function delivered(): Promise<void> {
  for (let tick = 0; tick < 5; tick++) await new Promise((done) => setTimeout(done, 0));
}

/** A request the fake server took (its path as sent, still encoded), with
 * its JSON or form body read. */
export interface Taken {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  cache: RequestCache;
  /** The browser sends it even after the page has gone. */
  keepalive: boolean;
  /** Aborts when the page gives up on the request, as an event stream's close does. */
  signal: AbortSignal;
  body: unknown;
}

type Reply = (taken: Taken & { params: Record<string, string> }) => unknown;

interface Route {
  method: Method;
  pattern: RegExp;
  names: string[];
  reply: Reply;
}

function compile(path: string): Pick<Route, "pattern" | "names"> {
  const names: string[] = [];
  const source = path.replace(/\{(\w+)\}/g, (_, name: string) => {
    names.push(name);
    // One path segment: the client encodes a `/` inside a parameter.
    return "([^/]+)";
  });
  return { pattern: new RegExp(`^${source}$`), names };
}

function asResponse(out: unknown): Response {
  return out instanceof Response ? out : Response.json(out);
}

async function bodyOf(request: Request): Promise<unknown> {
  if (request.method === "GET" || request.method === "DELETE") return undefined;
  const type = request.headers.get("Content-Type") ?? "";
  if (type.includes("json")) return request.json();
  if (type.includes("form")) return request.formData();
  return (await request.text()) || undefined;
}

/**
 * The server behind the generated client and `fetch`, for the length of one
 * test. Each request is recorded in `taken` as it is sent and answered by the
 * newest matching `on` route, else by `otherwise`: a `Response` as it is,
 * anything else as its JSON. A reply that throws fails the request the way a
 * network error does. A request nothing answers gets a 500, so a test never
 * reaches a real server. Every call in one test answers with the same server, so helpers that
 * serve a route of their own compose.
 */
export function fakeApi(): FakeApi {
  return current ?? (current = install());
}

let current: FakeApi | null = null;

function install() {
  const routes: Route[] = [];
  let fallback: Reply | null = null;
  const taken: Taken[] = [];
  async function serve(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = decodeURIComponent(url.pathname);
    const entry: Taken = {
      method: request.method,
      path: url.pathname,
      query: url.searchParams,
      headers: request.headers,
      cache: request.cache,
      keepalive: request.keepalive,
      signal: request.signal,
      body: undefined,
    };
    taken.push(entry);
    entry.body = await bodyOf(request.clone());
    for (const route of routes) {
      const match = route.method === request.method ? route.pattern.exec(path) : null;
      if (!match) continue;
      const params = Object.fromEntries(route.names.map((name, i) => [name, match[i + 1] ?? ""]));
      return asResponse(await route.reply({ ...entry, params }));
    }
    if (fallback) return asResponse(await fallback({ ...entry, params: {} }));
    return Response.json({ detail: `unexpected ${request.method} ${path}` }, { status: 500 });
  }
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => serve(new Request(input, init));
  onTestFinished(() => {
    globalThis.fetch = realFetch;
    current = null;
  });
  const server = {
    taken,
    on(method: Method, path: keyof paths, reply: Reply) {
      routes.unshift({ method, ...compile(path), reply });
      return server;
    },
    /** The requests taken with `method` at `path` (as sent, still encoded), oldest first. */
    sent(method: Method, path: string) {
      return taken.filter((t) => t.method === method && t.path === path);
    },
    /** Answers every request no route matches. */
    otherwise(reply: Reply) {
      fallback = reply;
      return server;
    },
  };
  return server;
}

export type FakeApi = ReturnType<typeof install>;
