import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { HeartIcon } from "@phosphor-icons/react/dist/csr/Heart";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { useState } from "react";
import type { MarketSnapshot, PhraseScore, ScoredListing, ProposalChoices } from "../../../types";
import { plural } from "../../../plural";
import { useNow } from "../../../hooks/useNow";
import { timeAgo } from "../../../components/ui/timeAgo";
import { Segmented } from "../../../components/ui/Segmented";
import { Chip } from "../../../components/ui/Chip";
import { PhoneSheet } from "../../../phone/PhoneSheet";
import { useIsPhone } from "../../../phone/usePhone";
import { MAX_TAGS, tagRefusal } from "../aiSeo/aiSeoTags";

export type MarketPanelState =
  | { kind: "loading"; queries: string[] | null }
  | { kind: "ready"; snapshot: MarketSnapshot }
  | { kind: "empty"; queries: string[] }
  | { kind: "failed"; reason: string };

/** This listing's tags, and the tags field's own add (plan P10): given, a phone opens a
 * listing in a sheet whose tags can be added. */
export interface MarketTags {
  current: readonly string[];
  add: (tag: string) => void;
}

/** Where AI Mode's summary scrolls to on a phone. */
export const RELATED_LISTINGS_ID = "details-related";

const EXAMPLES = 8;

function compact(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(n);
}

/** Whole numbers from 10 up, where tenths are noise. */
function perDay(n: number): string {
  return n >= 10 ? String(Math.round(n)) : n.toFixed(1);
}

/** A reason as a sentence, so "Nothing changed." can follow it. */
function sentence(reason: string): string {
  const trimmed = reason.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function Queries({ queries, searching }: { queries: string[]; searching?: boolean }) {
  return (
    <p className={searching ? "mkt-queries mkt-queries--searching" : "mkt-queries"}>
      <span className="inline-flex items-center gap-[3px] mr-[2px] font-semibold [&_svg]:size-[10px]">
        <MagnifyingGlassIcon weight="bold" aria-hidden="true" />{" "}
        {searching ? "Searching Etsy for" : "Searched Etsy for"}
      </span>{" "}
      {queries.map((q, i) => (
        <span key={q}>
          {i > 0 && (i === queries.length - 1 ? " and " : ", ")}
          <span className="mkt-query">“{q}”</span>
        </span>
      ))}
    </p>
  );
}

function Thumb({ url }: { url: string | null }) {
  const [broken, setBroken] = useState(false);
  if (url === null || broken) return <span className="mkt-thumb mkt-thumb--none" />;
  return (
    <img className="mkt-thumb" src={url} alt="" loading="lazy" onError={() => setBroken(true)} />
  );
}

function ListingRow({
  item,
  open,
  sheet,
  onToggle,
}: {
  item: ScoredListing;
  open: boolean;
  /** Opens a sheet (a phone's) rather than unfolding in place. */
  sheet: boolean;
  onToggle: () => void;
}) {
  return (
    <li className={open && !sheet ? "mkt-row mkt-row--open" : "mkt-row"}>
      <button
        className="mkt-row__main"
        type="button"
        aria-expanded={sheet ? undefined : open}
        aria-haspopup={sheet ? "dialog" : undefined}
        onClick={onToggle}
      >
        <span className="text-ink-faint text-xs font-bold [font-variant-numeric:tabular-nums] text-right">
          {item.rank}
        </span>
        <Thumb url={item.thumbnail_url} />
        <span className="grid gap-[1px] min-w-0">
          <span className="[display:-webkit-box] overflow-hidden [-webkit-box-orient:vertical] [-webkit-line-clamp:1] text-xs font-semibold leading-[1.35] [.mkt-row--open_&]:[-webkit-line-clamp:3]">
            {item.title}
          </span>
          <span className="mkt-row__shop">
            {item.own_shop ? (
              <span className="mkt-own">
                <StorefrontIcon weight="bold" aria-hidden="true" /> Your shop
              </span>
            ) : (
              item.shop_name
            )}
            {item.shop_rating !== null && (
              <>
                <span aria-hidden="true">·</span>
                <StarIcon weight="fill" className="mkt-star" aria-hidden="true" />{" "}
                {item.shop_rating.toFixed(1)}
              </>
            )}
          </span>
          <span className="mkt-row__metrics">
            <span title="Reviews on this listing">
              <StarIcon weight="bold" aria-hidden="true" /> {compact(item.reviews)}
            </span>
            {item.favourites_per_day !== null && (
              <span title="Favourites per day">
                <HeartIcon weight="bold" aria-hidden="true" /> {perDay(item.favourites_per_day)}/d
              </span>
            )}
            {item.views_per_day !== null && (
              <span title="Views per day">
                <EyeIcon weight="bold" aria-hidden="true" /> {perDay(item.views_per_day)}/d
              </span>
            )}
          </span>
        </span>
        <span
          className="grid gap-[3px] [justify-items:end]"
          title={`Market score ${item.score} of 100`}
        >
          <span className="text-[var(--seo-ink)] text-md font-bold [font-variant-numeric:tabular-nums]">
            {item.score}
          </span>
          <span className="mkt-score__bar">
            <span style={{ width: `${item.score}%` }} />
          </span>
        </span>
        <CaretDownIcon
          weight="bold"
          className="size-[10px] text-ink-faint [transition:transform_150ms_ease-out] [.mkt-row--open_&]:[transform:rotate(180deg)] phone:hidden"
          aria-hidden="true"
        />
      </button>
      {open && !sheet && (
        <div className="mkt-row__detail">
          {item.lead && <p className="mkt-row__lead">“{item.lead}”</p>}
          {item.tags.length > 0 && (
            <div className="mkt-row__tags">
              {item.tags.map((t) => (
                <span className="mkt-tag" key={t}>
                  {t}
                </span>
              ))}
            </div>
          )}
          <a
            className="mkt-link"
            href={`https://www.etsy.com/listing/${item.listing_id}`}
            target="_blank"
            rel="noreferrer"
          >
            Open on Etsy <ArrowSquareOutIcon weight="bold" aria-hidden="true" />
          </a>
        </div>
      )}
    </li>
  );
}

/** A listing's tags on a phone: the ones this listing shares are marked, and each of the
 * others adds through the tags field, within Etsy's limits. */
function ListingSheet({
  item,
  tags,
  onClose,
}: {
  item: ScoredListing;
  tags: MarketTags;
  onClose: () => void;
}) {
  const shared = item.tags.filter((t) => tags.current.includes(t)).length;
  const full = tags.current.length >= MAX_TAGS;
  return (
    <PhoneSheet title={`#${item.rank} on Etsy`} onClose={onClose}>
      <div className="grid gap-3 pb-4">
        <div className="flex items-center gap-3">
          <Thumb url={item.thumbnail_url} />
          <span className="grid min-w-0 gap-[2px]">
            <b className="text-md leading-[1.3]">{item.title}</b>
            <span className="text-sm text-ink-soft">
              {item.own_shop ? "Your shop" : item.shop_name}
            </span>
          </span>
        </div>
        {item.lead && <p className="m-0 text-sm text-ink-soft">“{item.lead}”</p>}
        {item.tags.length > 0 && (
          <div className="grid gap-2">
            <p className="m-0 flex items-baseline justify-between gap-2">
              <b className="text-sm">Its tags</b>
              <span className="text-xs text-ink-soft">{`${shared} shared with yours`}</span>
            </p>
            <div className="chips">
              {item.tags.map((tag) => {
                if (tags.current.includes(tag)) {
                  return (
                    <Chip key={tag} on title="Already one of your tags">
                      <CheckIcon weight="bold" aria-hidden="true" /> {tag}
                    </Chip>
                  );
                }
                const refusal = tagRefusal(tags.current, tag);
                return (
                  <Chip
                    key={tag}
                    ariaLabel={`Add ${tag}`}
                    disabled={refusal !== null}
                    {...(refusal === null ? {} : { title: refusal })}
                    onClick={() => tags.add(tag)}
                  >
                    <PlusIcon weight="bold" aria-hidden="true" /> {tag}
                  </Chip>
                );
              })}
            </div>
            {full && (
              <p className="hint m-0">{`You have ${MAX_TAGS} tags: remove one to add another.`}</p>
            )}
          </div>
        )}
        <a
          className="btn btn-secondary"
          href={`https://www.etsy.com/listing/${item.listing_id}`}
          target="_blank"
          rel="noreferrer"
        >
          Open on Etsy <ArrowSquareOutIcon weight="bold" aria-hidden="true" />
        </a>
      </div>
    </PhoneSheet>
  );
}

function Listings({ snapshot, tags }: { snapshot: MarketSnapshot; tags: MarketTags | null }) {
  const [open, setOpen] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const examples = snapshot.listings.slice(0, EXAMPLES);
  const rest = snapshot.listings.slice(EXAMPLES);
  const opened = snapshot.listings.find((item) => item.listing_id === open);
  const row = (item: ScoredListing) => (
    <ListingRow
      item={item}
      key={item.listing_id}
      open={open === item.listing_id}
      sheet={tags !== null}
      onToggle={() => setOpen(open === item.listing_id ? null : item.listing_id)}
    />
  );
  return (
    <>
      <p className="m-0 mt-[4px] text-ink-soft text-2xs font-bold">Examples shown to AI Mode</p>
      <ol className="mkt-list">{examples.map(row)}</ol>
      {rest.length > 0 &&
        (all ? (
          <>
            <p className="m-0 mt-[4px] text-ink-soft text-2xs font-bold">Also scored</p>
            <ol className="mkt-list">{rest.map(row)}</ol>
          </>
        ) : (
          <button className="mkt-more" type="button" onClick={() => setAll(true)}>
            Show {plural(rest.length, "more scored listing")}
          </button>
        ))}
      {tags !== null && opened !== undefined && (
        <ListingSheet item={opened} tags={tags} onClose={() => setOpen(null)} />
      )}
    </>
  );
}

export type Suggestions = Pick<ProposalChoices, "titles" | "tags" | "description_leads">;

function inSuggestions(phrase: string, suggestions: Suggestions): boolean {
  const wanted = phrase.toLowerCase();
  return (
    suggestions.tags.some((tag) => tag.toLowerCase() === wanted) ||
    [...suggestions.titles, ...suggestions.description_leads].some((text) =>
      text.toLowerCase().includes(wanted),
    )
  );
}

function Phrases({
  phrases,
  suggestions,
}: {
  phrases: PhraseScore[];
  suggestions: Suggestions | null;
}) {
  return (
    <>
      <p className="m-0 mt-[4px] text-ink-soft text-2xs font-bold">
        Tags the top listings share, strongest first
      </p>
      <ol className="mkt-phrases">
        {phrases.map((p) => (
          <li className="mkt-phrase" key={p.phrase}>
            <span className="mkt-phrase__text">
              {suggestions !== null && inSuggestions(p.phrase, suggestions) && (
                <CheckIcon
                  weight="bold"
                  className="mkt-phrase__used"
                  role="img"
                  aria-label="In your suggestions"
                />
              )}
              {p.phrase}
            </span>
            <span className="mkt-phrase__count">{plural(p.listings, "listing")}</span>
            <span className="mkt-score__bar">
              <span style={{ width: `${Math.round(p.score * 100)}%` }} />
            </span>
          </li>
        ))}
      </ol>
      {suggestions !== null && (
        <p className="mkt-foot">Ticked phrases made it into the current suggestions.</p>
      )}
    </>
  );
}

type View = "listings" | "phrases";

function ViewSwitch({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  return (
    <Segmented
      tabs
      label="Market view"
      className="mkt-seg"
      value={view}
      options={[
        { value: "listings", label: "Listings" },
        { value: "phrases", label: "Phrases" },
      ]}
      onChange={onChange}
    />
  );
}

export function MarketListingsPanel({
  state,
  proposal,
  tags = null,
}: {
  state: MarketPanelState;
  proposal: Suggestions | null;
  /** This listing's tags; a phone's listings add to them (spec R9). */
  tags?: MarketTags | null;
}) {
  const now = useNow();
  const phone = useIsPhone();
  const [view, setView] = useState<View>("listings");
  // A phone names it the way the prototype's section does (spec R9).
  const name = phone ? "Related listings" : "Similar Etsy Listings";
  return (
    <aside
      id={phone ? RELATED_LISTINGS_ID : undefined}
      className="mkt-panel phone:scroll-mt-(--editor-under-pins)"
      aria-label={name}
    >
      <header className="grid gap-[2px]">
        <h2 className="m-0 text-lg [text-wrap:balance]">{name}</h2>
        {state.kind === "ready" && (
          <span className="mkt-head__meta">
            {state.snapshot.scored} scored from {state.snapshot.found} found · searched{" "}
            {timeAgo(Date.parse(state.snapshot.searched_at), now)}
          </span>
        )}
      </header>

      {state.kind === "loading" && (
        <>
          {state.queries === null ? (
            <p className="mkt-queries mkt-queries--searching">
              <span className="inline-flex items-center gap-[3px] mr-[2px] font-semibold [&_svg]:size-[10px]">
                <MagnifyingGlassIcon weight="bold" aria-hidden="true" /> Choosing Etsy searches from
                the brief…
              </span>
            </p>
          ) : (
            <Queries queries={state.queries} searching />
          )}
          <ol className="mkt-list" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <li className="mkt-row mkt-row--skeleton" key={i}>
                <span className="mkt-skel mkt-skel--thumb" />
                <span className="mkt-skel-lines">
                  <span className="mkt-skel" />
                  <span className="mkt-skel mkt-skel--short" />
                </span>
              </li>
            ))}
          </ol>
        </>
      )}

      {state.kind === "empty" && (
        <>
          <Queries queries={state.queries} />
          <div className="mkt-note">
            <strong>No comparable listings found</strong>
            <span>
              Etsy returned nothing for these searches, even without the age filter. The suggestions
              were written from the design and brief alone.
            </span>
          </div>
        </>
      )}

      {state.kind === "failed" && (
        <div className="mkt-note mkt-note--failed">
          <strong>
            <WarningCircleIcon weight="bold" aria-hidden="true" /> Etsy market search failed
          </strong>
          <span>{sentence(state.reason)} Nothing changed. Run AI Mode again to retry.</span>
        </div>
      )}

      {state.kind === "ready" && (
        <>
          <Queries queries={state.snapshot.queries} />
          <ViewSwitch view={view} onChange={setView} />
          {view === "listings" ? (
            <Listings snapshot={state.snapshot} tags={phone ? tags : null} />
          ) : (
            <Phrases phrases={state.snapshot.phrases} suggestions={proposal} />
          )}
        </>
      )}
    </aside>
  );
}
