import { useCallback } from "react";
import {
  type MessageKind,
  previewMessage,
  type MessagePreview as Filled,
  type SampleOrder,
} from "../../../api/listingMessages";
import { type Shown, useFilled } from "./useFilled";
import { MUTED, PREVIEW, PREVIEW_ERROR, PREVIEW_HEAD, SEG } from "./ui";

const BUBBLE =
  "rounded-[14px_14px_14px_4px] bg-neutral-100 px-4 py-3 [box-shadow:var(--shadow-sm)]";

/** The text filled by the server as one of the listing's samples would read it, by the rule
 * drafts use, with each filled value marked. */
export function MessagePreview({
  listing,
  kind,
  text,
  label,
  samples,
  sample,
  onSample,
}: {
  listing: string;
  kind: MessageKind;
  text: string;
  label: string;
  samples: SampleOrder[];
  sample: string | null;
  onSample: (id: string) => void;
}) {
  const fill = useCallback(
    (next: string) => previewMessage(listing, kind, next, sample),
    [listing, kind, sample],
  );
  const shown = useFilled(fill, text);
  return (
    <div className={PREVIEW}>
      <div className={PREVIEW_HEAD}>
        <span>{label}</span>
        {samples.length > 0 && (
          <div className={SEG} role="radiogroup" aria-label="Sample order">
            {samples.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={s.id === sample}
                className={`seg-opt${s.id === sample ? " seg-opt--on" : ""}`}
                onClick={() => onSample(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {samples.length === 0 && (
        <span className={MUTED}>
          This listing has no samples yet, so each placeholder shows its name.
        </span>
      )}
      <FilledBody shown={shown} />
    </div>
  );
}

export function FilledBody({ shown }: { shown: Shown }) {
  if (shown === null) return <div className={BUBBLE} aria-busy="true" />;
  if (shown.kind === "refused")
    return (
      <p className={PREVIEW_ERROR} role="alert">
        {shown.message}
      </p>
    );
  return <FilledText filled={shown.filled} />;
}

/** A filled message as the buyer reads it, each filled value marked, and how many lines were
 * left out for want of a value. */
function FilledText({ filled }: { filled: Filled }) {
  const { lines, dropped } = filled;
  return (
    <>
      <div className={BUBBLE}>
        <p className="m-0 whitespace-pre-line text-[14px] leading-[1.55]">
          {lines.map((line, row) => (
            <span key={row}>
              {row > 0 && "\n"}
              {line.map((segment, index) =>
                segment.placeholder ? (
                  <mark
                    key={index}
                    className="bm-fill rounded-[3px] bg-[color-mix(in_srgb,var(--color-accent)_16%,transparent)] px-[2px] py-0 text-inherit"
                    title={`{${segment.placeholder}}`}
                  >
                    {segment.text}
                  </mark>
                ) : (
                  segment.text
                ),
              )}
            </span>
          ))}
        </p>
      </div>
      {dropped > 0 && <span className={MUTED}>{droppedText(dropped)}</span>}
    </>
  );
}

function droppedText(dropped: number): string {
  const lines = dropped === 1 ? "1 line" : `${dropped} lines`;
  return `${lines} left out: this order has no value for it.`;
}
