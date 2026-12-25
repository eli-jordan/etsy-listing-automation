import { useId } from "react";
import { Link } from "react-router-dom";
import type { BatchReview, ReviewListing, ReviewSetupLine } from "../../../api/batches";
import type { useEditorLinks } from "../editorUrls";
import { SetupFacts } from "../parts/SetupFacts";
import { PartLine } from "../parts/PartLine";

/** There while the part is pointed at or has the focus, a moment after the pointer comes, so one on
 * its way past opens nothing. */
const CARD =
  "invisible absolute top-full left-[-10px] z-20 w-max max-w-[420px] min-w-[280px] pt-[8px] opacity-0 [transition:opacity_0.12s_ease,visibility_0.12s] group-hover/part:visible group-hover/part:opacity-100 group-hover/part:[transition-delay:0.12s] group-has-focus-visible/part:visible group-has-focus-visible/part:opacity-100";

/** What a listing is made with, in one line. Each part shows on hover what it is and which file it
 * comes from, and opens the listing's editor where it is chosen. When the line doesn't fit, the
 * garment and the description are cut and the price stays whole. */
export function HeaderSetup({
  listing: { setup },
  batchs,
  editor,
  canAsk,
  onAsk,
}: {
  listing: ReviewListing;
  batchs: BatchReview["setup"];
  editor: ReturnType<typeof useEditorLinks>;
  canAsk: (line: ReviewSetupLine) => boolean;
  onAsk: (line: ReviewSetupLine) => void;
}) {
  const id = useId();
  return (
    <ul
      aria-label="Made with"
      className="m-0 mt-[2px] flex h-[1.4em] list-none items-center gap-[18px] p-0 leading-[1.4] max-[1360px]:gap-[12px]"
    >
      {setup.map((line) => (
        <li
          key={line.part}
          className={`group/part relative ${line.part === "pricing" ? "flex-none" : "min-w-0"}`}
        >
          <Link
            to={editor.setup[line.part]}
            onClick={editor.remember}
            aria-describedby={`${id}${line.part}`}
            className="block text-inherit no-underline hover:underline hover:[text-decoration-color:var(--color-accent)] hover:underline-offset-[4px]"
          >
            <PartLine line={line} />
          </Link>
          <div className={CARD}>
            <div className="rounded-[12px] border border-divider bg-neutral-100 px-[14px] py-[12px] [box-shadow:var(--shadow-md)]">
              <div id={`${id}${line.part}`}>
                <SetupFacts line={line} batchs={batchs[line.part]} />
              </div>
              <div className="mt-[10px] flex items-center justify-between gap-[12px] text-sm text-ink-muted">
                Click to open in the editor
                {canAsk(line) && (
                  <button type="button" onClick={() => onAsk(line)} className="btn-quiet m-0">
                    Choose again
                  </button>
                )}
              </div>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
