import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { type FilterGroup, optionsOf } from "../components/filterTokens";

/** A list page's search (`?q=`) and filters (`?status=` and the like) in the address, replaced
 * rather than pushed, so Back from an item comes back to the same list and a link (a Dashboard
 * count, a template's Used by N batches) chooses the filters. */
export function useAddressFilters() {
  const [params, setParams] = useSearchParams();
  // The field types into state: the address lags a render behind, which would move the caret.
  const [query, setQuery] = useState(() => params.get("q") ?? "");
  // `params` lags a render behind setParams, so each edit builds on the last address asked for.
  const latest = useRef(params);
  useLayoutEffect(() => {
    latest.current = params;
  }, [params]);
  const set = useCallback(
    (name: string, value: string) => {
      const updated = new URLSearchParams(latest.current);
      if (value === "") updated.delete(name);
      else updated.set(name, value);
      latest.current = updated;
      setParams(updated, { replace: true });
    },
    [setParams],
  );
  const addressQuery = params.get("q") ?? "";
  useEffect(
    function copySearchToAddress() {
      if (addressQuery !== query) set("q", query);
    },
    [addressQuery, query, set],
  );
  /** The filter `?key=` holds: one of `labels`, or `"all"`; `fallback` for a bare address. Its
   * choices count `items` by `of`. */
  function filter<T>(
    key: string,
    title: string,
    items: T[],
    of: (item: T) => string,
    labels: Record<string, string>,
    fallback = "all",
  ): FilterGroup {
    const named = params.get(key) ?? "";
    const value = named === "all" || Object.hasOwn(labels, named) ? named : fallback;
    return {
      key,
      title,
      value,
      options: optionsOf(items, of, labels, value),
      onChange: (chosen) => set(key, chosen === fallback ? "" : chosen),
    };
  }
  return { filter, query, setQuery };
}
