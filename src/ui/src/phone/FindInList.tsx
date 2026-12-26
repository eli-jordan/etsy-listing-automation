import { ListMagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/ListMagnifyingGlass";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { useCallback, useState } from "react";
import { FilterGroups } from "../components/FilterSearch";
import { type FilterGroup, typeQuery } from "../components/filterTokens";
import { Chip } from "../components/ui/Chip";
import { PhoneSheet } from "./PhoneSheet";
import { ROUND_TOOL } from "./roundTool";

export interface ListFilters {
  groups: FilterGroup[];
  query: string;
  setQuery: (query: string) => void;
  /** A search or a filter may be hiding something. */
  filtering: boolean;
}

/** A phone list's one button for search and filters, filled while they may hide something. Its
 * sheet has the search over the filters' choices, and the list behind follows along. */
export function FindInList({
  label,
  placeholder,
  filters,
  found,
  total,
  className = "",
}: {
  /** What the list holds: "orders". */
  label: string;
  placeholder: string;
  filters: ListFilters;
  /** How many of the `total` the list shows. */
  found: number;
  total: number;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const { groups, query, setQuery, filtering } = filters;
  return (
    <>
      <button
        type="button"
        className={`head-find ${ROUND_TOOL} w-[44px] [&>svg]:size-[23px] ${filtering ? "[background:var(--color-accent)]! text-bg" : "text-text"} ${className}`}
        aria-label={`Search and filter ${label}${filtering ? " (on)" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <ListMagnifyingGlassIcon weight="bold" aria-hidden="true" />
      </button>
      {open && (
        <PhoneSheet title={`Find ${label}`} onClose={close}>
          <form
            className="label-search flex min-h-[48px] items-center gap-2 rounded-[24px] border border-divider bg-neutral-100 px-3 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent [&>svg]:size-[18px] [&>svg]:flex-none [&>svg]:text-ink-soft"
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              close();
            }}
          >
            <MagnifyingGlassIcon weight="bold" aria-hidden="true" />
            <input
              className="label-search__field"
              type="search"
              enterKeyHint="search"
              aria-label={`Search ${label}`}
              placeholder={placeholder}
              value={query}
              onChange={(event) => typeQuery(event.target.value, groups, setQuery)}
            />
          </form>
          <p className="mx-1 mt-2 mb-3 text-md text-ink-muted" role="status">
            {found === 0 ? `No ${label} match` : `Showing ${found} of ${total} ${label}`}
          </p>
          <FilterGroups groups={groups} total={total} />
        </PhoneSheet>
      )}
    </>
  );
}

/** The search and the filters in use, over the list: each goes with its x. */
export function Narrowed({
  filters: { groups, query, setQuery },
}: {
  filters: Pick<ListFilters, "groups" | "query" | "setQuery">;
}) {
  const on = groups.filter((group) => group.value !== "all");
  const search = query.trim();
  if (search === "" && on.length === 0) return null;
  return (
    <div className="chips mb-3">
      {search !== "" && (
        <Chip on onRemove={() => setQuery("")} removeLabel="Clear the search">
          {`“${search}”`}
        </Chip>
      )}
      {on.map((group) => {
        const name =
          group.options.find((option) => option.value === group.value)?.label ?? group.value;
        return (
          <Chip
            key={group.key}
            on
            onRemove={() => group.onChange("all")}
            removeLabel={`Remove ${name}`}
          >
            {name}
          </Chip>
        );
      })}
    </div>
  );
}
