import { useEffect, useState } from "react";
import {
  type MessageKind,
  type MessagePreview as Filled,
  previewMessage,
  type SampleOrder,
} from "../../../api/listingMessages";

const DEBOUNCE_MS = 250;

type Shown = { kind: "filled"; filled: Filled } | { kind: "refused"; message: string } | null;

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
  const shown = useFilled(listing, kind, text, sample);
  return (
    <div className="bm-preview">
      <div className="bm-preview__head">
        <span>{label}</span>
        {samples.length > 0 && (
          <div className="seg bm-seg" role="radiogroup" aria-label="Sample order">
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
        <span className="bm-muted">
          This listing has no samples yet, so each placeholder shows its name.
        </span>
      )}
      <Body shown={shown} />
    </div>
  );
}

function useFilled(listing: string, kind: MessageKind, text: string, sample: string | null) {
  const [shown, setShown] = useState<Shown>(null);
  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => {
      previewMessage(listing, kind, text, sample).then(
        (filled) => live && setShown({ kind: "filled", filled }),
        (error: unknown) =>
          live &&
          setShown({
            kind: "refused",
            message: error instanceof Error ? error.message : String(error),
          }),
      );
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [listing, kind, text, sample]);
  return shown;
}

function Body({ shown }: { shown: Shown }) {
  if (shown === null) return <div className="bm-bubble" aria-busy="true" />;
  if (shown.kind === "refused")
    return (
      <p className="bm-preview__error" role="alert">
        {shown.message}
      </p>
    );
  return <FilledText filled={shown.filled} />;
}

/** A filled message as the buyer reads it, each filled value marked, and how many lines were
 * left out for want of a value. The follow-up messages tab shows its preview the same way. */
export function FilledText({ filled }: { filled: Filled }) {
  const { lines, dropped } = filled;
  return (
    <>
      <div className="bm-bubble">
        <p className="bm-filled">
          {lines.map((line, row) => (
            <span key={row}>
              {row > 0 && "\n"}
              {line.map((segment, index) =>
                segment.placeholder ? (
                  <mark key={index} className="bm-fill" title={`{${segment.placeholder}}`}>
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
      {dropped > 0 && <span className="bm-muted">{droppedText(dropped)}</span>}
    </>
  );
}

function droppedText(dropped: number): string {
  const lines = dropped === 1 ? "1 line" : `${dropped} lines`;
  return `${lines} left out: this order has no value for it.`;
}
