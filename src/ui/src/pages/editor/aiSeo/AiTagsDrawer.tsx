import type { SeoRationaleEntry, SeoWarningEntry } from "../../../types";
import { AiModeMark, AiSeoDisclosure, SuggestionHeading } from "./AiChoiceDrawer";
import { canToggleTag } from "./aiSeoTags";

export function AiTagsDrawer({
  tags,
  selected,
  maxTags,
  staleReason,
  rationale,
  warnings,
  observedText,
  onToggle,
  onAcceptBest,
  onClose,
  enter = false,
}: {
  tags: string[];
  selected: string[];
  /** Etsy's tag limit: how many the best pool holds and how many can be picked. */
  maxTags: number;
  staleReason: string | null;
  rationale: SeoRationaleEntry[];
  warnings: SeoWarningEntry[];
  observedText: string;
  onToggle: (tag: string) => void;
  onAcceptBest: () => void;
  onClose: () => void;
  enter?: boolean;
}) {
  const relevantRationale = rationale.filter((entry) => entry.used_in.includes("tags"));
  const best = tags.slice(0, maxTags);
  const more = tags.slice(maxTags);

  return (
    <div
      className={enter ? "seo-suggestion-slot seo-suggestion-slot--draw" : "seo-suggestion-slot"}
    >
      <aside
        className={staleReason ? "seo-suggestion seo-suggestion--stale" : "seo-suggestion"}
        role="region"
        aria-label="tag AI suggestions"
      >
        <div className="seo-suggestion__topline">
          <div className="seo-suggestion__identity">
            <AiModeMark />
            <SuggestionHeading staleReason={staleReason}>20 ranked suggestions</SuggestionHeading>
          </div>
          <div className="seo-suggestion__actions">
            <button className="seo-suggestion__quiet-action" onClick={onClose} type="button">
              Close
            </button>
            <button onClick={onAcceptBest} type="button">
              {`Accept best ${maxTags}`}
            </button>
          </div>
        </div>

        <TagPool
          label={`Best ${maxTags}`}
          tags={best}
          selected={selected}
          maxTags={maxTags}
          onToggle={onToggle}
        />
        <TagPool
          label="More options"
          tags={more}
          selected={selected}
          maxTags={maxTags}
          onToggle={onToggle}
        />

        <p className="m-0 mt-[7px] text-ink-55 text-[10px]">
          {selected.length} of {maxTags} tags selected
        </p>

        <AiSeoDisclosure
          rationale={relevantRationale}
          warnings={warnings}
          observedText={observedText}
        />
      </aside>
    </div>
  );
}

function TagPool({
  label,
  tags,
  selected,
  maxTags,
  onToggle,
}: {
  label: string;
  tags: string[];
  selected: string[];
  maxTags: number;
  onToggle: (tag: string) => void;
}) {
  return (
    <div className="seo-tag-group">
      <small>{label}</small>
      <div className="seo-tag-pool">
        {tags.map((tag) => {
          const active = selected.includes(tag);
          const disabled = !canToggleTag(selected, tag, maxTags);
          return (
            <button
              aria-disabled={disabled}
              aria-pressed={active}
              className={active ? "seo-tag-choice seo-tag-choice--selected" : "seo-tag-choice"}
              disabled={disabled}
              key={tag}
              onClick={() => onToggle(tag)}
              type="button"
            >
              {`${active ? "✓" : "+"} ${tag}`}
            </button>
          );
        })}
      </div>
    </div>
  );
}
