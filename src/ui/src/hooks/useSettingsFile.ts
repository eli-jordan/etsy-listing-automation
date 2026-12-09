import { useState, useSyncExternalStore } from "react";
import type { QueryKey } from "@tanstack/react-query";
import type { Refusal } from "../api/refusal";
import type { SaveStatus } from "../components/ui/SaveState";
import { errorMessage } from "../errors";
import { queryClient, useData } from "../shell/query";
import { WRITTEN, WriteLoop } from "./writeLoop";

export type FieldErrors = Partial<Record<string, string>>;
/** The leaves of a field its newest refused save carried, as a patch, and that save's number. */
export type Refused<C> = { patch: Partial<C>; attempt: number };
export type FileSave<T> = { kind: "saved"; file: T } | Refusal;

type Changes = Record<string, unknown>;
type Job = () => Promise<void>;

/** A settings file the page reads with a revision and patches leaf by leaf. `adoptSaved`: show
 * the file each save answers with, rather than the one last read. */
export interface SettingsFile<T extends { revision: string }, C extends Changes> {
  key: QueryKey;
  load: () => Promise<T>;
  send: (revision: string, changes: C) => Promise<FileSave<T>>;
  readFailed: string;
  saveFailed: string;
  adoptSaved?: boolean;
}

/** The value a leaf's newest save carried, and why it failed. */
type RetainedFailure = { value: unknown; message: string; refusal: number | null };

interface View<C> {
  status: SaveStatus;
  fieldErrors: FieldErrors;
  pending: Partial<C>;
}

const IDLE: SaveStatus = { kind: "idle" };
const SAVING: SaveStatus = { kind: "saving" };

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

function settledStatus(
  failure: string | undefined,
  remaining: number,
  acknowledged: boolean,
): SaveStatus {
  if (failure !== undefined) return { kind: "error", message: failure };
  if (remaining > 0) return SAVING;
  return acknowledged ? { kind: "saved" } : IDLE;
}

/** One save: its leaves, and its place among the saves of each. */
interface Sent {
  mine: number;
  leaves: [string, unknown][];
  retain: boolean;
}

/**
 * The saves of one settings file, outside React so a late answer reads the state as it is now.
 * Saves go out one at a time through a write loop of jobs, each naming the revision the last
 * answer carried. A failed leaf is held for Retry and never rides along with a sibling's save,
 * since the server refuses a whole patch for one bad leaf. A stale answer stops every later save
 * until a reload adopts the file again.
 */
class SettingsWrites<T extends { revision: string }, C extends Changes> {
  private view: View<C> = { status: IDLE, fieldErrors: {}, pending: {} };
  private listeners = new Set<() => void>();
  private pendingLeaves: ReadonlyMap<string, unknown> = new Map();
  private revision: string | null = null;
  private waiting = 0;
  private conflicted = false;
  private sequence = 0;
  private version = 0;
  private newestSave = new Map<string, number>();
  private failed = new Map<string, RetainedFailure>();
  private acknowledged = false;
  // One job per save, never merged: the debounce is off, so each save goes out once queued.
  private readonly loop = new WriteLoop<Job[]>({
    send: async (jobs) => {
      for (const job of jobs) await job();
      return WRITTEN;
    },
    merge: (older, newer) => [...older, ...newer],
    failed: errorMessage,
    due: ignore,
  });

  constructor(private readonly file: SettingsFile<T, C>) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  snapshot = () => this.view;

  /** Reads the file, adopting its revision as the one the next save names. */
  load = async () => {
    const loaded = await this.file.load();
    this.revision = loaded.revision;
    this.conflicted = false;
    this.newestSave = new Map();
    this.failed = new Map();
    this.acknowledged = false;
    this.pendingLeaves = new Map();
    this.show({ status: IDLE, fieldErrors: {} });
    this.version += 1;
    return { file: loaded, version: this.version };
  };

  /** Reads the file again once every save queued before it is answered. */
  reload = () =>
    this.after(() => queryClient.refetchQueries({ queryKey: this.file.key, exact: true }));

  /** Runs `next` once every save queued before it is answered. `next` doesn't join the queue,
   * so a reload it starts never waits on itself. */
  after = <R>(next: () => Promise<R>): Promise<R> =>
    this.enqueue(() => Promise.resolve()).then(next);

  /** Runs after every queued save, naming the revision they left. */
  writeOutside = <R>(write: (revision: string) => Promise<R>) =>
    this.after(() => write(this.revision ?? ""));

  refusal = (field: keyof C & string): Refused<C> | null => {
    const held = [...this.failed].filter(
      ([path, { refusal }]) => refusal !== null && (path === field || answers(path, field)),
    );
    if (held.length === 0) return null;
    const patch = patchOf(held.map(([path, { value }]) => [path, value])) as Partial<C>;
    const attempt = Math.max(...held.map(([, failure]) => failure.refusal ?? 0));
    return { patch, attempt };
  };

  /** Forgets a failure of these leaves; a queued write still goes. */
  discard = (changes: C) => {
    if (this.conflicted) return;
    const discarded = leaves(changes);
    for (const [path] of discarded) this.failed.delete(path);
    this.clearAnswered(discarded);
    this.settle(this.waiting);
  };

  /**
   * Resolves `null` when a conflict skipped the save and rejects when the request failed. A
   * caller that reports and retries its own failure saves with `retain: false`.
   */
  save = (
    changes: C,
    { retain = true }: { retain?: boolean } = {},
  ): Promise<FileSave<T> | null> => {
    if (this.conflicted) return Promise.resolve(null);
    const sent: Sent = { mine: ++this.sequence, leaves: leaves(changes), retain };
    for (const [path] of sent.leaves) {
      this.newestSave.set(path, sent.mine);
      this.failed.delete(path);
    }
    this.pendingLeaves = new Map([...this.pendingLeaves, ...sent.leaves]);
    this.waiting += 1;
    this.show({ status: SAVING });
    return this.enqueue(() => this.send(changes, sent));
  };

  retry = () => {
    if (!this.failed.size) return Promise.resolve(null);
    const changes = patchOf([...this.failed].map(([path, { value }]) => [path, value]));
    return this.save(changes as C);
  };

  /** `status` reports what these fail with, so they never reject. */
  queueSave = (changes: C) => void this.save(changes).catch(ignore);
  queueRetry = () => void this.retry().catch(ignore);

  private enqueue<R>(job: () => Promise<R>): Promise<R> {
    return new Promise<R>((resolve, reject) => {
      this.loop.edit([() => job().then(resolve, reject)]);
      void this.loop.flush();
    });
  }

  private async send(changes: C, sent: Sent): Promise<FileSave<T> | null> {
    try {
      if (this.conflicted || this.revision === null) return null;
      const outcome = await this.file.send(this.revision, changes);
      if (outcome.kind === "saved") this.saved(outcome.file, sent);
      else if (outcome.kind === "stale") {
        this.conflicted = true;
        this.show({ status: { kind: "conflict", message: outcome.message } });
      } else this.fail(sent, outcome.fieldErrors.__root__ ?? "Not saved", outcome.fieldErrors);
      return outcome;
    } catch (error) {
      this.fail(sent, errorMessage(error, this.file.saveFailed));
      throw error;
    } finally {
      this.answered(sent);
      this.waiting -= 1;
    }
  }

  private saved(file: T, sent: Sent) {
    this.acknowledged = true;
    this.revision = file.revision;
    if (this.file.adoptSaved)
      queryClient.setQueryData<{ file: T; version: number }>(
        this.file.key,
        (read) => read && { ...read, file },
      );
    this.clearAnswered(sent.leaves);
    if (this.waiting === 1) this.settle(0);
  }

  private fail(sent: Sent, message: string, errors: FieldErrors = {}) {
    const current = this.newest(sent);
    if (!sent.retain || current.length === 0) {
      this.settle(this.waiting - 1);
      return;
    }
    // An error only an older value of a leaf earned is not shown.
    const shown = Object.entries(errors).filter(
      ([key]) => !answeredBy(key, sent.leaves) || answeredBy(key, current),
    );
    const refused = Object.keys(errors);
    for (const [path, value] of current) {
      const isRefused = refused.some((key) => answers(key, path));
      this.failed.set(path, { value, message, refusal: isRefused ? sent.mine : null });
    }
    this.acknowledged = false;
    this.show({
      fieldErrors: { ...this.view.fieldErrors, ...Object.fromEntries(shown) },
      status: { kind: "error", message },
    });
  }

  /** The leaves of `sent` no later save has replaced. */
  private newest(sent: Sent) {
    return sent.leaves.filter(([path]) => this.newestSave.get(path) === sent.mine);
  }

  private answered(sent: Sent) {
    const done = new Set(this.newest(sent).map(([path]) => path));
    this.pendingLeaves = new Map([...this.pendingLeaves].filter(([path]) => !done.has(path)));
    this.show({});
  }

  private settle(remaining: number) {
    if (this.conflicted) return;
    const outstanding = [...this.failed.values()].pop();
    this.show({ status: settledStatus(outstanding?.message, remaining, this.acknowledged) });
  }

  private clearAnswered(changes: [string, unknown][]) {
    const kept = Object.entries(this.view.fieldErrors).filter(([key]) => !answeredBy(key, changes));
    this.show({ fieldErrors: Object.fromEntries(kept) });
  }

  private show(next: Partial<View<C>>) {
    this.view = { ...this.view, ...next, pending: patchOf(this.pendingLeaves) as Partial<C> };
    for (const listener of this.listeners) listener();
  }
}

/**
 * A settings file read through the query cache and saved through its write loop. A reload waits
 * for every queued save, then adopts the file afresh; `loadedVersion` counts the reads, so a
 * form keyed by it starts again from each.
 */
export function useSettingsFile<T extends { revision: string }, C extends Changes>(
  file: SettingsFile<T, C>,
) {
  const [writes] = useState(() => new SettingsWrites(file));
  const view = useSyncExternalStore(writes.subscribe, writes.snapshot);
  // Dropped when the page goes, so a later visit reads the file afresh.
  const read = useData({ queryKey: file.key, queryFn: writes.load, gcTime: 0 });
  return {
    file: read.data?.file ?? null,
    loadedVersion: read.data?.version ?? 0,
    loadError: read.error ? errorMessage(read.error, file.readFailed) : null,
    status: view.status,
    fieldErrors: view.fieldErrors,
    pending: view.pending,
    locked: view.status.kind === "conflict",
    save: writes.save,
    queueSave: writes.queueSave,
    discard: writes.discard,
    refusal: writes.refusal,
    retry: writes.queueRetry,
    reload: writes.reload,
    writeOutside: writes.writeOutside,
  };
}
