import { type QueryFunction, type QueryKey, queryOptions } from "@tanstack/react-query";
import createClient, { type Middleware } from "openapi-fetch";
import createQueryHooks from "openapi-react-query";
import type { paths } from "./schema";

/** What a refusal carries beside its sentence. */
interface Extras {
  /** Field errors, keyed by field. */
  fieldErrors?: Record<string, string>;
  /** On a run start refused because a run already holds it, that run, to reattach to. */
  activeRun?: string | null;
  /** On an upload refused before staging, what to do about it. */
  remedy?: string | null;
  /** On a backup repository Create refused, the destination holding its copy: connect it. */
  connectFrom?: string | null;
}

/** Why a call to the server failed: its status, the server's sentence for the seller
 * (`detail`), and whatever the refusal carries beside it. */
export class ApiError extends Error {
  readonly fieldErrors: Record<string, string>;
  readonly activeRun: string | null;
  readonly remedy: string | null;
  readonly connectFrom: string | null;

  constructor(
    readonly status: number,
    message: string,
    extras: Extras = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.fieldErrors = extras.fieldErrors ?? {};
    this.activeRun = extras.activeRun ?? null;
    this.remedy = extras.remedy ?? null;
    this.connectFrom = extras.connectFrom ?? null;
  }

  /** The failure a response with a failing status stands for. */
  static async of(response: Response): Promise<ApiError> {
    const body = parsed(await response.clone().text());
    const text = (key: string) => (typeof body?.[key] === "string" ? body[key] : null);
    return new ApiError(
      response.status,
      text("detail") ?? `The server could not do that (${response.status}).`,
      {
        fieldErrors: isRecord(body?.field_errors) ? stringValues(body.field_errors) : {},
        activeRun: text("active_run"),
        remedy: text("remedy"),
        connectFrom: text("connect_from"),
      },
    );
  }
}

function parsed(text: string): Record<string, unknown> | null {
  try {
    const body: unknown = JSON.parse(text);
    return isRecord(body) ? body : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValues(record: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(record).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

/** The one error path: every failing answer `client` gets throws its `ApiError`, and so does
 * a request that never reached the server (status 0). A cancelled request stays an abort. */
const throwFailures: Middleware = {
  async onResponse({ response }) {
    if (!response.ok) throw await ApiError.of(response);
  },
  onError({ error }) {
    // An abort from another realm (jsdom's DOMException) isn't an `instanceof Error`.
    const aborted =
      typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
    return aborted ? undefined : new ApiError(0, "The server could not be reached.");
  },
};

/**
 * The typed client. Same origin: Vite's dev proxy forwards /api, and production is served by
 * the FastAPI app. It looks `fetch` up on each call, so a test's fake server answers it.
 */
export const client = createClient<paths>({ baseUrl: "", fetch: (request) => fetch(request) });
client.use(throwFailures);

/** Typed TanStack Query options for `client`'s calls, keyed `[method, path, init]`. */
export const $api = createQueryHooks(client);

/**
 * `$api.queryOptions(...)` as the app's queries see it: it fails with the `ApiError` the one
 * error path throws, whatever error body the route declares.
 * `useData(apiQuery($api.queryOptions("get", "/api/orders")))`.
 */
export function apiQuery<T, K extends QueryKey>(made: {
  queryKey: K;
  queryFn: QueryFunction<T, K>;
}) {
  return queryOptions<T, Error, T, K>({ queryKey: made.queryKey, queryFn: made.queryFn });
}

/** The data of a call `client` answered; a failure has already thrown. */
export async function dataOf<T>(call: Promise<{ data?: T }>): Promise<T> {
  const { data } = await call;
  if (data === undefined) throw new Error("The server answered without a body.");
  return data;
}

/** The data of a call, or `null` when the server answers one of `statuses` (by default a 404:
 * nothing there). */
export async function dataOrNull<T>(
  call: Promise<{ data?: T }>,
  statuses: readonly number[] = [404],
): Promise<T | null> {
  try {
    return await dataOf(call);
  } catch (failure) {
    if (failure instanceof ApiError && statuses.includes(failure.status)) return null;
    throw failure;
  }
}

/** The client before the one error path: failures come back as `error`. Being retired area
 * by area in favour of `client`. */
export const api = createClient<paths>({ baseUrl: "" });

export type Widened<T> = T extends readonly (infer Item)[]
  ? Widened<Item>[]
  : T extends object
    ? { [K in keyof T]: Widened<T[K]> }
    : T;

/** openapi-fetch widens fixed-length tuples (a `BoundingBox`'s corners, an RGB
 * triple) to arrays; the server's response model checks the lengths. */
export function withTuples<T>(data: Widened<T>): T {
  return data as T;
}

/** The generated request type spells a file field `string`; openapi-fetch
 * sends a `FormData` as it is and the browser sets the boundary. */
export function formBody<Body>(form: FormData): Body {
  return form as unknown as Body;
}

export function detailMessage(error: unknown, fallback: string): string {
  const detail = (error as { detail?: unknown } | undefined)?.detail;
  return typeof detail === "string" ? detail : fallback;
}

/** What an `api` call answers: `data` on success, `error` (the body) otherwise. */
export interface Answer<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

type Failure = new (message: string) => Error;

/**
 * The data of a successful answer, for a module whose failures are `Failure`.
 * Anything else throws `Failure` with `message`, or with the server's `detail`
 * when it sent one and `detail` is set.
 */
export function dataOr(Failure: Failure, { detail = false } = {}) {
  return function data<T>(answer: Answer<T>, message: string): T {
    if (answer.error || !answer.data) {
      throw new Failure(detail ? detailMessage(answer.error, message) : message);
    }
    return answer.data;
  };
}
