import createClient from "openapi-fetch";
import type { paths } from "./schema";

// Same origin: Vite's dev proxy forwards /api, and production is served by the FastAPI app.
export const api = createClient<paths>({ baseUrl: "" });

type Widened<T> = T extends readonly (infer Item)[]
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
