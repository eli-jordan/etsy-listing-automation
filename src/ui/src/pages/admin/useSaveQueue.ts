import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SaveStatus } from "../../components/ui/SaveState";

export type { SaveStatus };

export type SaveOutcome =
  | { kind: "saved"; revision: string }
  | { kind: "stale"; message: string }
  | { kind: "refused"; message: string; fieldErrors: FieldErrors };

export type FieldErrors = Partial<Record<string, string>>;
export type RefusedValue<T> = { value: T; attempt: number };

type Changes = Record<string, unknown>;

/** The value a leaf's newest save carried, and why it failed. */
type RetainedFailure = { value: unknown; message: string; refusal: number | null };

const ignore = () => undefined;

const isRecord = (value: unknown): value is Changes =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A patch's leaves by dotted path; a list or an empty object is one leaf. The server merges a
 * patch leaf by leaf, so each leaf is saved, superseded, refused and retried on its own. */
function leaves(patch: Changes, prefix = ""): [string, unknown][] {
  return Object.entries(patch).flatMap(([key, value]): [string, unknown][] =>
    isRecord(value) && Object.keys(value).length > 0
      ? leaves(value, `${prefix}${key}.`)
      : [[`${prefix}${key}`, value]],
  );
}

/** The patch some leaves make. */
function patchOf(entries: Iterable<[string, unknown]>): Changes {
  const patch: Changes = {};
  for (const [path, value] of entries) {
    const parts = path.split(".");
    const leaf = parts.pop() ?? path;
    let node = patch;
    for (const part of parts) {
      const existing = node[part];
      const child = isRecord(existing) ? existing : {};
      node[part] = child;
      node = child;
    }
    node[leaf] = value;
  }
  return patch;
}

/** Field errors are keyed by patch path, so one answers a leaf when either path holds the other. */
const answers = (errorKey: string, path: string) =>
  errorKey === path || errorKey.startsWith(`${path}.`) || path.startsWith(`${errorKey}.`);

const answeredBy = (errorKey: string, changes: [string, unknown][]) =>
  changes.some(([path]) => answers(errorKey, path));

/**
 * `save` resolves `null` when a conflict skipped it and rejects when the
 * request failed. A caller that reports and retries its own failure saves
 * with `retain: false`.
 */
export function useSaveQueue<C extends Changes, O extends SaveOutcome>({
  send,
  fallbackMessage,
  onSaved,
}: {
  send: (revision: string, changes: C) => Promise<O>;
  onSaved?: (outcome: Extract<O, { kind: "saved" }>) => void;
  fallbackMessage: string;
}) {
  const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pendingLeaves, setPendingLeaves] = useState<ReadonlyMap<string, unknown>>(new Map());
  const pending = useMemo(() => patchOf(pendingLeaves) as Partial<C>, [pendingLeaves]);
  const adopt = useRef(onSaved);
  useEffect(() => {
    adopt.current = onSaved;
  });
  const revision = useRef<string | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);
  const conflicted = useRef(false);
  const sequence = useRef(0);
  const newestSave = useRef(new Map<string, number>());
  const failed = useRef(new Map<string, RetainedFailure>());
  const acknowledged = useRef(false);

  const settle = useCallback((remaining: number) => {
    if (conflicted.current) return;
    const outstanding = [...failed.current.values()].pop();
    setStatus(settledStatus(outstanding?.message, remaining, acknowledged.current));
  }, []);

  const clearAnswered = useCallback((changes: [string, unknown][]) => {
    setFieldErrors((errors) =>
      Object.fromEntries(Object.entries(errors).filter(([key]) => !answeredBy(key, changes))),
    );
  }, []);

  const reset = useCallback((loaded: string) => {
    revision.current = loaded;
    conflicted.current = false;
    newestSave.current = new Map();
    failed.current = new Map();
    acknowledged.current = false;
    setPendingLeaves(new Map());
    setFieldErrors({});
    setStatus({ kind: "idle" });
  }, []);

  const afterSaves = useCallback(<T>(next: () => Promise<T>) => queue.current.then(next), []);

  const refusal = useCallback(<K extends keyof C & string>(field: K): RefusedValue<C[K]> | null => {
    const held = [...failed.current].filter(
      ([path, { refusal }]) => refusal !== null && (path === field || answers(path, field)),
    );
    if (held.length === 0) return null;
    const value = patchOf(held.map(([path, { value }]) => [path, value]))[field];
    const attempt = Math.max(...held.map(([, failure]) => failure.refusal ?? 0));
    return { value: value as C[K], attempt };
  }, []);

  const discard = useCallback(
    (changes: C) => {
      if (conflicted.current) return;
      const discarded = leaves(changes);
      for (const [path] of discarded) failed.current.delete(path);
      clearAnswered(discarded);
      settle(waiting.current);
    },
    [clearAnswered, settle],
  );

  const save = useCallback(
    (changes: C, { retain = true }: { retain?: boolean } = {}): Promise<O | null> => {
      if (conflicted.current) return Promise.resolve(null);
      const mine = ++sequence.current;
      const sent = leaves(changes);
      for (const [path] of sent) {
        newestSave.current.set(path, mine);
        failed.current.delete(path);
      }
      setPendingLeaves((held) => new Map([...held, ...sent]));
      const newest = () => sent.filter(([path]) => newestSave.current.get(path) === mine);
      const answered = () => {
        const done = new Set(newest().map(([path]) => path));
        setPendingLeaves((held) => new Map([...held].filter(([path]) => !done.has(path))));
      };
      const fail = (message: string, errors: FieldErrors = {}) => {
        const current = newest();
        if (!retain || current.length === 0) {
          settle(waiting.current - 1);
          return;
        }
        // An error only an older value of a leaf earned is not shown.
        const shown = Object.entries(errors).filter(
          ([key]) => !answeredBy(key, sent) || answeredBy(key, current),
        );
        setFieldErrors((held) => ({ ...held, ...Object.fromEntries(shown) }));
        const refused = Object.keys(errors);
        for (const [path, value] of current) {
          const isRefused = refused.some((key) => answers(key, path));
          failed.current.set(path, { value, message, refusal: isRefused ? mine : null });
        }
        acknowledged.current = false;
        setStatus({ kind: "error", message });
      };
      waiting.current += 1;
      setStatus({ kind: "saving" });

      const run = async (): Promise<O | null> => {
        try {
          if (conflicted.current || revision.current === null) return null;
          const outcome = await send(revision.current, changes);
          if (outcome.kind === "saved") {
            acknowledged.current = true;
            revision.current = outcome.revision;
            adopt.current?.(outcome as Extract<O, { kind: "saved" }>);
            clearAnswered(sent);
            if (waiting.current === 1) settle(0);
          } else if (outcome.kind === "stale") {
            conflicted.current = true;
            setStatus({ kind: "conflict", message: outcome.message });
          } else {
            fail(outcome.fieldErrors.__root__ ?? "Not saved", outcome.fieldErrors);
          }
          return outcome;
        } catch (error) {
          fail(error instanceof Error ? error.message : fallbackMessage);
          throw error;
        } finally {
          answered();
          waiting.current -= 1;
        }
      };
      const next = queue.current.then(run, run);
      queue.current = next.catch(() => undefined);
      return next;
    },
    [send, fallbackMessage, settle, clearAnswered],
  );

  const retry = useCallback(() => {
    if (!failed.current.size) return Promise.resolve(null);
    const changes = patchOf([...failed.current].map(([path, { value }]) => [path, value]));
    return save(changes as C);
  }, [save]);

  /** `status` reports what these fail with, so they never reject. */
  const queueSave = useCallback((changes: C) => void save(changes).catch(ignore), [save]);
  const queueRetry = useCallback(() => void retry().catch(ignore), [retry]);

  /** Runs after every queued save, naming the revision they left. */
  const writeOutside = useCallback(
    <T>(write: (revision: string) => Promise<T>) => afterSaves(() => write(revision.current ?? "")),
    [afterSaves],
  );

  return {
    status,
    fieldErrors,
    pending,
    save,
    discard,
    refusal,
    retry,
    reset,
    queueSave,
    queueRetry,
    afterSaves,
    writeOutside,
    locked: status.kind === "conflict",
  };
}

function settledStatus(
  failure: string | undefined,
  remaining: number,
  acknowledged: boolean,
): SaveStatus {
  if (failure !== undefined) return { kind: "error", message: failure };
  if (remaining > 0) return { kind: "saving" };
  return acknowledged ? { kind: "saved" } : { kind: "idle" };
}
