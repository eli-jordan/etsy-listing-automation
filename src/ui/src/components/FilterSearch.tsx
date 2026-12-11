import { FunnelSimpleIcon } from "@phosphor-icons/react/dist/csr/FunnelSimple";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { type KeyboardEvent, useCallback, useRef, useState } from "react";
import { useMenuDismiss } from "../hooks/useMenuDismiss";
import { PhoneSheet } from "../phone/PhoneSheet";
import { useIsPhone } from "../phone/usePhone";
import { Chip } from "./ui/Chip";
import { type FilterGroup, finishedToken, namesValue, tokenValue } from "./filterTokens";

function Groups({ groups, total }: { groups: FilterGroup[]; total: number }) {
  return (
    <div className="flex flex-col gap-4 pb-2">
      {groups
        .filter((group) => group.options.length > 0)
        .map((group) => (
          <div key={group.key} className="flex flex-col gap-2">
            <span className="eyebrow">{group.title}</span>
            <div className="chips" role="radiogroup" aria-label={group.title}>
              {[{ value: "all", label: "Any", count: total }, ...group.options].map((option) => (
                <Chip
                  key={option.value}
                  role="radio"
                  on={group.value === option.value}
                  onClick={() => group.onChange(option.value)}
                >
                  {option.label}
                  {option.count !== undefined && (
                    <span className="font-normal opacity-70">{option.count}</span>
                  )}
                </Chip>
              ))}
            </div>
          </div>
        ))}
    </div>
  );
}

/** A list page's one search field. Its filters live in it as chips (`status:draft`), set from
 * the filter button's choices (a sheet on a phone, a popover on the desktop), by typing the
 * token and a space, and removed with their x or Backspace in an empty field. */
export function FilterSearch({
  groups,
  query,
  onQuery,
  label,
  placeholder,
  total,
}: {
  groups: FilterGroup[];
  query: string;
  onQuery: (query: string) => void;
  /** What the list holds ("listings"): the field's name and the choices' title. */
  label: string;
  placeholder: string;
  /** Every item: the count beside each group's Any. */
  total: number;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const root = useRef<HTMLDivElement>(null);
  const phone = useIsPhone();
  useMenuDismiss(open && !phone, root, close);
  const on = groups.filter((group) => group.value !== "all");
  const field = useRef<HTMLInputElement>(null);

  function type(text: string) {
    const token = finishedToken(text);
    const group = groups.find((g) => g.key === token?.key);
    const option = group?.options.find((o) => token !== null && namesValue(token.value, o.value));
    if (token === null || group === undefined || option === undefined) return onQuery(text);
    group.onChange(option.value);
    onQuery(token.rest);
  }

  function backspace(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace" && query === "") on.at(-1)?.onChange("all");
  }

  return (
    <div
      ref={root}
      className="relative mb-4 flex w-fit max-w-full items-center gap-2 phone:mb-3 phone:w-auto"
    >
      <div
        className="label-search input flex min-h-[36px] w-[420px] max-w-full cursor-text flex-wrap items-center gap-1 px-2 py-[4px] focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent phone:min-h-[44px] phone:w-auto phone:flex-1 phone:rounded-[22px] phone:px-3 [&>svg]:size-[15px] [&>svg]:flex-none [&>svg]:text-ink-soft phone:[&>svg]:size-[18px]"
        onClick={() => field.current?.focus()}
      >
        <MagnifyingGlassIcon weight="bold" aria-hidden="true" />
        {on.map((group) => {
          const token = `${group.key}:${tokenValue(group.value)}`;
          return (
            <Chip
              key={group.key}
              on
              onRemove={() => group.onChange("all")}
              removeLabel={`Remove ${token}`}
            >
              {token}
            </Chip>
          );
        })}
        <input
          ref={field}
          className="label-search__field"
          type="search"
          aria-label={`Search ${label}`}
          placeholder={on.length === 0 ? placeholder : "Search…"}
          value={query}
          onChange={(event) => type(event.target.value)}
          onKeyDown={backspace}
        />
      </div>
      <button
        type="button"
        className={`btn btn-icon size-[36px] rounded-pill border border-divider phone:size-[44px] [&_svg]:size-[18px] ${on.length > 0 ? "[background:var(--color-accent)] text-[#fff]" : ""}`}
        aria-label={on.length > 0 ? `Filters (${on.length} on)` : "Filters"}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        <FunnelSimpleIcon weight="bold" aria-hidden="true" />
      </button>
      {open && phone && (
        <PhoneSheet title={`Filter ${label}`} onClose={close}>
          <Groups groups={groups} total={total} />
        </PhoneSheet>
      )}
      {open && !phone && (
        <div
          className="menu absolute top-[calc(100%+4px)] right-0 z-20 w-[340px] max-w-[calc(100vw-2*var(--space-4))] p-3"
          role="dialog"
          aria-label={`Filter ${label}`}
        >
          <Groups groups={groups} total={total} />
        </div>
      )}
    </div>
  );
}
