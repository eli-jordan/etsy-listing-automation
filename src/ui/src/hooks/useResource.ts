import { useCallback, useEffect, useRef, useState } from "react";
import { onRefresh } from "../shell/refresh";
import { useLatest } from "./useLatest";

export interface ResourceOptions {
  /** The data is shown only while `key` is the one it was loaded for, so a
   * page switched to another item shows nothing rather than the last one's. */
  key?: unknown;
  /** Anything whose change loads again, keeping the data on show meanwhile. */
  version?: unknown;
  /** Load again on the shell's refresh signal. `page: false` for data the
   * shell shows on every page, which alone doesn't make a page pullable. */
  refresh?: { page: boolean };
  /** Load again every `poll` milliseconds. */
  poll?: number;
  /** Window events that mean the data changed here and should load again. */
  events?: readonly string[];
  /** The error text a failed load shows; by default the error's own message. */
  failed?: string | ((error: unknown) => string);
}

export interface Resource<T> {
  data: T | undefined;
  /** Why the latest load failed; empty once one succeeds. */
  error: string;
  reload: () => Promise<void>;
  /** Changes the data held for the current key, as an answer would. */
  setData: (update: (current: T | undefined) => T) => void;
}

function errorText(failed: ResourceOptions["failed"], error: unknown): string {
  if (typeof failed === "string") return failed;
  if (failed) return failed(error);
  return error instanceof Error ? error.message : String(error);
}

/**
 * The answer of `load`, loaded on mount and whenever `load` or `key` changes,
 * plus the refresh signal and `events` when asked. Loads are numbered, so a
 * slow earlier answer never lands over a newer one, and one still out when
 * `load` changes or the component unmounts is dropped. A null `load` loads
 * nothing. Pass a stable `load` (`useCallback`): a new one loads again.
 */
export function useResource<T>(
  load: (() => Promise<T>) | null,
  { key, version, refresh, poll, events = [], failed }: ResourceOptions = {},
): Resource<T> {
  const [held, setHeld] = useState<{ key: unknown; value: T } | null>(null);
  const [error, setError] = useState("");
  const latest = useRef(0);
  const failure = useLatest(failed);

  const reload = useCallback((): Promise<void> => {
    if (!load) return Promise.resolve();
    const ticket = ++latest.current;
    return load().then(
      (value) => {
        if (ticket !== latest.current) return;
        setHeld({ key, value });
        setError("");
      },
      (e: unknown) => {
        if (ticket === latest.current) setError(errorText(failure.current, e));
      },
    );
  }, [load, key, failure]);

  const page = refresh?.page;
  const eventNames = events.join(" ");
  useEffect(() => {
    void reload();
    const again = () => void reload();
    const stop = page === undefined ? undefined : onRefresh(reload, { page });
    const names = eventNames ? eventNames.split(" ") : [];
    for (const name of names) window.addEventListener(name, again);
    const timer = poll ? setInterval(again, poll) : undefined;
    return () => {
      latest.current += 1;
      clearInterval(timer);
      stop?.();
      for (const name of names) window.removeEventListener(name, again);
    };
  }, [reload, page, poll, eventNames, version]);

  const setData = useCallback(
    (update: (current: T | undefined) => T) =>
      setHeld((current) => ({
        key,
        value: update(current && current.key === key ? current.value : undefined),
      })),
    [key],
  );

  return { data: held && held.key === key ? held.value : undefined, error, reload, setData };
}
