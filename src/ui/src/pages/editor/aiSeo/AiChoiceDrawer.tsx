import type { SeoRationaleEntry, SeoWarningEntry } from "../../../types";

type Field = "title" | "description_lead";

const FIELD_LABEL: Record<Field, string> = {
  title: "title",
  description_lead: "description lead",
};

export function AiChoiceDrawer({
  field,
  options,
  staleReason,
  rationale,
  warnings,
  observedText,
  onChoose,
  onReject,
  enter = false,
}: {
  field: Field;
  options: string[];
  staleReason: string | null;
  rationale: SeoRationaleEntry[];
  warnings: SeoWarningEntry[];
  observedText: string;
  onChoose: (value: string) => void;
  onReject: () => void;
  enter?: boolean;
}) {
  const relevantRationale = rationale.filter((entry) => entry.used_in.includes(field));

  return (
    <div
      className={enter ? "seo-suggestion-slot seo-suggestion-slot--draw" : "seo-suggestion-slot"}
    >
      <aside
        className={staleReason ? "seo-suggestion seo-suggestion--stale" : "seo-suggestion"}
        role="region"
        aria-label={`${FIELD_LABEL[field]} AI suggestions`}
      >
        <div className="seo-suggestion__topline">
          <div className="seo-suggestion__identity">
            <AiModeMark />
            <SuggestionHeading staleReason={staleReason}>Choose one suggestion</SuggestionHeading>
          </div>
          <button className="seo-suggestion__quiet-action" onClick={onReject} type="button">
            Reject all
          </button>
        </div>

        <div className="seo-choice-list">
          {options.map((option, index) => (
            <button key={option} onClick={() => onChoose(option)} type="button">
              <span>{index + 1}</span>
              {option}
            </button>
          ))}
        </div>

        <AiSeoDisclosure
          rationale={relevantRationale}
          warnings={warnings}
          observedText={observedText}
        />
      </aside>
    </div>
  );
}

export function SuggestionHeading({
  staleReason,
  children,
}: {
  staleReason: string | null;
  children: string;
}) {
  return <span>{staleReason ? `Out of date: ${staleReason}. Still usable` : children}</span>;
}

export function AiModeMark() {
  return (
    <span className="seo-suggestion__brand">
      <svg aria-hidden="true" viewBox="0 0 20 20" width="13" height="13">
        <path
          className="seo-sparkle-primary"
          d="M8.2 2.2c.5 3.1 1.5 4.1 4.6 4.6-3.1.5-4.1 1.5-4.6 4.6-.5-3.1-1.5-4.1-4.6-4.6 3.1-.5 4.1-1.5 4.6-4.6Z"
        />
        <path
          className="seo-sparkle-secondary"
          d="M14.5 11.2c.3 2 1 2.7 3 3-2 .3-2.7 1-3 3-.3-2-1-2.7-3-3 2-.3 2.7-1 3-3Z"
        />
      </svg>
      AI Mode
    </span>
  );
}

/** Warnings, rationale, and observed OCR text as one collapsed disclosure per
 * drawer. Trademark findings are warnings, never a hard refusal. */
export function AiSeoDisclosure({
  rationale,
  warnings,
  observedText,
}: {
  rationale: SeoRationaleEntry[];
  warnings: SeoWarningEntry[];
  observedText: string;
}) {
  if (rationale.length === 0 && warnings.length === 0 && observedText === "") return null;

  return (
    <details className="mt-[7px] text-ink-soft text-2xs [&_summary]:cursor-pointer [&_summary]:font-bold [&_ul]:mt-[3px] [&_ul]:mb-[6px] [&_ul]:mx-0 [&_ul]:pl-[16px]">
      <summary>Why these suggestions?</summary>
      {rationale.length > 0 && (
        <div>
          <p className="eyebrow m-0 mb-1 block">Rationale</p>
          <ul>
            {rationale.map((entry) => (
              <li key={entry.phrase}>
                <strong>{entry.phrase}</strong> — {entry.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <div>
          <p className="eyebrow m-0 mb-1 block">Warnings</p>
          <ul>
            {warnings.map((warning, index) => (
              <li key={index}>{warning.message}</li>
            ))}
          </ul>
        </div>
      )}
      {observedText !== "" && (
        <div>
          <p className="eyebrow m-0 mb-1 block">Observed image text</p>
          <p>{observedText}</p>
        </div>
      )}
    </details>
  );
}
