import type { Middleware } from "openapi-fetch";
import { onTestFinished } from "vitest";
import { api } from "../api/client";
import type { paths } from "../api/schema";

/** A canned `api` answer, for `vi.spyOn(api, "GET").mockResolvedValue(...)`. */
export function answer(status: number, data?: unknown, error?: unknown): never {
  return { data, error, response: new Response(null, { status }) } as never;
}

/** A 200 answer carrying `data`. */
export const ok = (data: unknown): never => answer(200, data);

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** A request the fake server took, with its JSON or form body read. */
export interface Taken {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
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
    return "(.+?)";
  });
  return { pattern: new RegExp(`^${source}$`), names };
}

async function bodyOf(request: Request): Promise<unknown> {
  if (request.method === "GET" || request.method === "DELETE") return undefined;
  const type = request.headers.get("Content-Type") ?? "";
  if (type.includes("json")) return request.json();
  if (type.includes("form")) return request.formData();
  return (await request.text()) || undefined;
}

/**
 * The server behind the generated client, for the length of one test. Each
 * request is recorded in `taken` and answered by the newest matching `on`
 * route: a `Response` as it is, anything else as its JSON. A request no route
 * answers gets a 500, so a test never reaches a real server.
 */
export function fakeApi() {
  const routes: Route[] = [];
  const taken: Taken[] = [];
  const middleware: Middleware = {
    async onRequest({ request }) {
      const url = new URL(request.url);
      const path = decodeURIComponent(url.pathname);
      const entry: Taken = {
        method: request.method,
        path,
        query: url.searchParams,
        headers: request.headers,
        body: await bodyOf(request.clone()),
      };
      taken.push(entry);
      for (const route of routes) {
        const match = route.method === request.method ? route.pattern.exec(path) : null;
        if (!match) continue;
        const params = Object.fromEntries(route.names.map((name, i) => [name, match[i + 1] ?? ""]));
        const out = await route.reply({ ...entry, params });
        return out instanceof Response ? out : Response.json(out);
      }
      return Response.json({ detail: `unexpected ${request.method} ${path}` }, { status: 500 });
    },
  };
  api.use(middleware);
  onTestFinished(() => api.eject(middleware));
  const server = {
    taken,
    on(method: Method, path: keyof paths, reply: Reply) {
      routes.unshift({ method, ...compile(path), reply });
      return server;
    },
  };
  return server;
}
