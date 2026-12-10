import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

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
  const param = (name: string) => params.get(name) ?? "";
  return { param, set, query, setQuery };
}
