import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import {
  type KeyboardEvent,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { batchesQuery, listingsQuery, ordersQuery } from "../api/queries";
import { LoadingLine } from "../components/ui/EmptyState";
import { useModal } from "../hooks/useModal";
import { pageLoaded, usePagePrefetch } from "../shell/pagePrefetch";
import { useData } from "../shell/query";
import { beforeTyping, type Entry, type Lists, type Picture, prepare, search } from "./entries";
import { recents } from "./recents";
import { KEY } from "./ui";

const REST_MS = 150;
const LIST = "jump-results";
const NONE: Lists = { orders: [], listings: [], batches: [] };

/** The lists the box looks through, as the app last read them, and again as they arrive. */
function useEntries() {
  const orders = useData(ordersQuery);
  const listings = useData(listingsQuery);
  const batches = useData(batchesQuery);
  const rows = orders.data?.orders ?? NONE.orders;
  const entries = useMemo(
    () =>
      prepare({
        orders: rows,
        listings: listings.data ?? NONE.listings,
        batches: batches.data ?? NONE.batches,
      }),
    [rows, listings.data, batches.data],
  );
  const loading = orders.isPending || listings.isPending || batches.isPending;
  return { entries, orders: rows, loading };
}

const ON: Record<Picture["on"], string> = {
  photo: "bg-neutral-200 object-cover",
  light: "bg-[#f1ede6] object-contain p-[2px]",
  dark: "bg-[#2a2a2c] object-contain p-[2px]",
};
const SQUARE = "size-[36px] flex-none rounded-[7px]";

function Thumb({ picture }: { picture: Picture | null }) {
  if (picture)
    return (
      <img className={`${SQUARE} ${ON[picture.on]}`} src={picture.url} alt="" decoding="async" />
    );
  return (
    <span className={`${SQUARE} grid place-items-center bg-neutral-200`} aria-hidden="true">
      →
    </span>
  );
}

const optionId = (entry: Entry) => `jump:${entry.id}`;

const Option = memo(function Option({
  entry,
  on,
  onAim,
  onPick,
}: {
  entry: Entry;
  on: boolean;
  onAim: (id: string) => void;
  onPick: (entry: Entry) => void;
}) {
  return (
    <div
      id={optionId(entry)}
      role="option"
      aria-selected={on}
      className={`flex scroll-my-[34px] cursor-pointer items-center gap-3 rounded-[10px] px-[10px] py-[7px] text-base ${on ? "bg-accent-200" : ""}`}
      // Not on entering: results that change under a pointer that is still leave the highlight.
      onMouseMove={() => onAim(entry.id)}
      onClick={() => onPick(entry)}
    >
      <Thumb picture={entry.picture} />
      <span className="min-w-0 flex-1 truncate">{entry.label}</span>
      {entry.hint && (
        <span className="max-w-[40%] flex-none truncate text-sm text-ink-muted tabular-nums">
          {entry.hint}
        </span>
      )}
      {on && (
        <kbd className={KEY} aria-hidden="true">
          ↵
        </kbd>
      )}
    </div>
  );
});

/** Searches the listings, orders, batches, pages and actions, and opens one. Focus stays in the
 * field while the arrows move the highlight, and goes back to where it was on close. */
export function JumpBox({
  typed,
  onClose,
  onShown,
}: {
  /** What was typed before it was there. */
  typed: string;
  onClose: () => void;
  onShown: () => void;
}) {
  const navigate = useNavigate();
  const here = useLocation().pathname;
  const { entries, orders, loading } = useEntries();
  const [opened] = useState(recents);
  const [query, setQuery] = useState(typed);
  const [aimed, setAimed] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useModal(box, onClose);

  useLayoutEffect(() => {
    const before = document.activeElement;
    field.current?.focus();
    return () => {
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);
  useEffect(onShown, [onShown]);

  const groups = query.trim()
    ? search(entries, query, aimed)
    : beforeTyping(entries, { orders, recents: opened, here, aimed });
  const hits = groups.flatMap((group) => group.entries);
  const at = Math.max(
    hits.findIndex(({ id }) => id === aimed),
    0,
  );
  const hit = hits[at];
  // Held by name from the first moment, so a list that arrives later doesn't move it.
  if ((hit?.id ?? null) !== aimed) setAimed(hit?.id ?? null);

  const { schedule, cancel } = usePagePrefetch(REST_MS);
  const to = hit?.to;
  useEffect(() => {
    // Each letter waits anew, so typing asks for nothing.
    if (to !== undefined) schedule(to);
    return cancel;
  }, [to, query, schedule, cancel]);

  const pick = useCallback(
    (entry: Entry) => {
      onClose();
      // In the press itself: the router's own way leaves the page to be drawn later, and a browser
      // holds that back until after its next frame, sometimes several.
      void navigate(entry.to, { flushSync: pageLoaded(entry.to) });
    },
    [navigate, onClose],
  );
  const step = (by: 1 | -1) => {
    const next = hits[at + by];
    if (!next) return;
    setAimed(next.id);
    document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const act = {
      ArrowDown: () => step(1),
      ArrowUp: () => step(-1),
      Enter: () => hit && pick(hit),
    }[event.key];
    // Enter also ends a word typed through an input method.
    if (!act || event.nativeEvent.isComposing) return;
    event.preventDefault();
    act();
  };

  return (
    <div className="fixed inset-0 z-[100] motion-reduce:transition-none [transition:opacity_120ms_ease-out] starting:opacity-0">
      <div className="modal-backdrop" data-testid="jump-outside" onClick={onClose} />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label="Search or jump to"
        className="relative mx-auto mt-[12vh] w-[660px] max-w-[calc(100vw-32px)] overflow-hidden rounded-[16px] bg-neutral-100 [box-shadow:0_30px_90px_rgb(0_0_0/40%)] motion-reduce:transition-none [transition:translate_120ms_ease-out] starting:-translate-y-[6px]"
      >
        <div className="flex items-center gap-3 border-b border-b-divider px-[18px] py-[15px]">
          <MagnifyingGlassIcon weight="bold" className="size-[20px] flex-none" aria-hidden="true" />
          <input
            ref={field}
            role="combobox"
            aria-label="Search or jump to"
            aria-autocomplete="list"
            aria-expanded={hit !== undefined}
            aria-controls={LIST}
            aria-activedescendant={hit && optionId(hit)}
            autoComplete="off"
            spellCheck={false}
            placeholder="Find a listing, order or batch, or do something…"
            className="min-w-0 flex-1 p-0 font-body text-[18px] font-medium text-text outline-none [background:none] [border:0]"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setAimed(null);
            }}
            onKeyDown={onKeyDown}
          />
          <kbd className={KEY} aria-hidden="true">
            Esc
          </kbd>
        </div>
        <div
          id={LIST}
          role="listbox"
          aria-label="Results"
          className="max-h-[66vh] overflow-y-auto px-[8px] pt-[6px] pb-[12px] empty:hidden"
          // The field keeps the focus.
          onMouseDown={(event) => event.preventDefault()}
        >
          {groups.map(({ title, entries: members }, n) => (
            <div key={title} role="group" aria-labelledby={`jump-group-${n}`}>
              <div
                id={`jump-group-${n}`}
                className="px-[10px] pt-[10px] pb-[4px] font-heading text-sm font-bold text-ink-muted"
              >
                {title}
              </div>
              {members.map((entry) => (
                <Option
                  key={entry.id}
                  entry={entry}
                  on={entry === hit}
                  onAim={setAimed}
                  onPick={pick}
                />
              ))}
            </div>
          ))}
        </div>
        {!hit && (
          <div className="px-[18px] py-[16px] text-ink-muted">
            {loading ? <LoadingLine /> : <p role="status">{`Nothing matches “${query.trim()}”`}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
