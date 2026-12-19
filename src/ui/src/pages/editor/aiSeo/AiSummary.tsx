import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import type { ReactNode } from "react";
import { timeAgo } from "../../../components/ui/timeAgo";
import { useNow } from "../../../hooks/useNow";
import { prefersReducedMotion } from "../../../phone/motion";
import { PANEL } from "../../../phone/GlassDetail";
import type { ListingProposal, ProposalResolution } from "../../../types";
import { RELATED_LISTINGS_ID, type MarketPanelState } from "../market/MarketListingsPanel";

/** The field each waiting suggestion sits under, by its control's id (DetailsTab). */
const FIELDS: { section: keyof ProposalResolution; label: string; control: string }[] = [
  { section: "title", label: "Title", control: "details-title" },
  { section: "tags", label: "Tags", control: "details-tag-draft" },
  { section: "lead", label: "Opening paragraph", control: "details-description-lead" },
];

function scrollTo(element: Element | null | undefined) {
  element?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
}

function Row({
  icon,
  label,
  note,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  note: string;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="flex w-full items-center gap-3 font-body rounded-[14px] [background:var(--color-neutral-100)] p-3 text-left min-h-[44px]"
        onClick={onClick}
      >
        {icon}
        <span className="grid flex-1 min-w-0">
          <b className="text-md">{label}</b>
          <span className="text-sm text-[var(--seo-ink)]">{note}</span>
        </span>
        <CaretRightIcon weight="bold" className="size-[14px] text-ink-faint" aria-hidden="true" />
      </button>
    </li>
  );
}

/**
 * On a phone, what AI Mode left waiting, at the top of Listing details: one link per field
 * whose choices still wait under it (spec R9, interactions *Listing details*), and one to the
 * related listings the run compared. The choices themselves stay the desktop's drawers.
 */
export function AiSummary({
  proposal,
  tags,
  market,
}: {
  proposal: ListingProposal;
  tags: readonly string[];
  market: MarketPanelState | null;
}) {
  const now = useNow();
  const choices = proposal.proposal;
  const notes: Record<keyof ProposalResolution, string> = {
    title: `Pick 1 of ${choices.titles.length}`,
    tags: `${choices.tags.filter((t) => tags.includes(t)).length} of ${choices.tags.length} picked`,
    lead: `Pick 1 of ${choices.description_leads.length}`,
  };
  const waiting = FIELDS.filter((f) => proposal.resolution[f.section] === "pending");
  if (waiting.length === 0) return null;
  const snapshot = market?.kind === "ready" ? market.snapshot : null;
  const own = snapshot?.listings.find((l) => l.own_shop);
  const compared = `${snapshot?.scored ?? 0} on Etsy compared`;
  const heading = `${waiting.length} ${waiting.length === 1 ? "suggestion" : "suggestions"} waiting`;
  const dot = (
    <span
      className="size-[22px] shrink-0 rounded-[50%] [background:var(--seo-ink)]"
      aria-hidden="true"
    />
  );
  return (
    <section className={`${PANEL} mb-4`} aria-label="AI suggestions waiting">
      <header className="flex items-center gap-2 text-[var(--seo-ink)]">
        <SparkleIcon weight="fill" className="size-[16px]" aria-hidden="true" />
        <b className="flex-1 text-md">{heading}</b>
        <span className="text-xs text-ink-soft">{`AI Mode · ${timeAgo(Date.parse(proposal.generated_at), now)}`}</span>
      </header>
      <ul className="m-0 grid list-none gap-2 p-0">
        {waiting.map((f) => (
          <Row
            key={f.section}
            icon={dot}
            label={f.label}
            note={notes[f.section]}
            onClick={() => scrollTo(document.getElementById(f.control)?.closest(".field"))}
          />
        ))}
        {snapshot !== null && (
          <Row
            icon={
              <span className="grid size-[22px] shrink-0 place-items-center rounded-[50%] [background:var(--ink-soft)] text-[var(--color-neutral-100)]">
                <MagnifyingGlassIcon weight="bold" className="size-[11px]" aria-hidden="true" />
              </span>
            }
            label="Related listings"
            note={own ? `${compared} · you rank #${own.rank}` : compared}
            onClick={() => scrollTo(document.getElementById(RELATED_LISTINGS_ID))}
          />
        )}
      </ul>
    </section>
  );
}
