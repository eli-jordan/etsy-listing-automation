import { ApiError } from "./client";

/**
 * How a revision-checked write refuses. `stale`: nothing was written; reload,
 * then try again. `connectFrom`: a destination holding a copy of the
 * repository, which Create refused: connect it instead.
 */
export type Refusal =
  | { kind: "stale"; message: string }
  | {
      kind: "refused";
      message: string;
      fieldErrors: Record<string, string>;
      connectFrom?: string;
    };

/** A refusal the form shows: a `412` (the file changed since the page read it), or a `409` or
 * `422` with the fields it refuses. Any other failure is not one. */
export function refusalOf(error: unknown): Refusal | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 412) return { kind: "stale", message: error.message };
  if (error.status !== 409 && error.status !== 422) return null;
  return {
    kind: "refused",
    message: error.message,
    fieldErrors: error.fieldErrors,
    ...(error.connectFrom && { connectFrom: error.connectFrom }),
  };
}

/** What `write` resolves to, or the refusal it met; any other failure throws. */
export async function orRefusal<T>(write: Promise<T>): Promise<T | Refusal> {
  try {
    return await write;
  } catch (failure) {
    const refusal = refusalOf(failure);
    if (refusal) return refusal;
    throw failure;
  }
}
