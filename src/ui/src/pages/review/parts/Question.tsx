import { type MouseEvent, useState } from "react";
import { Link } from "react-router-dom";
import type { BatchReview, ReviewSetupLine, SetupPart } from "../../../api/batches";
import { OVER_REVIEW } from "../../editor/wayBack";
import { type Answer, answersOf, PART } from "../reviewRules";
import { Key } from "./Key";

/** Under the pointer it has a tint and no ring. The pointer rests here from the button before, and a
 * ring is this page's sign for what is chosen. */
const ANSWER =
  "flex min-h-[44px] min-w-0 cursor-pointer items-center gap-[12px] rounded-[8px] border-0 py-[3px] pr-[10px] pl-[14px] text-left text-ink-muted no-underline [background:var(--color-neutral-100)] [box-shadow:var(--shadow-sm)] [font:400_var(--text-sm)/1.3_var(--font-body)] hover:[background:color-mix(in_srgb,var(--color-accent)_9%,var(--color-neutral-100))] max-[1360px]:gap-[7px] max-[1360px]:pr-[8px] max-[1360px]:pl-[10px] max-[1360px]:[font-size:var(--text-xs)]";

/** In the page's foot the two answers stand beside the question, on a card under it. At a phone's
 * foot they are as high as the button they stand for. */
const LAID = {
  foot: {
    box: "flex items-center max-[1360px]:gap-[6px]",
    asks: "flex-none pr-[6px] pl-[10px] whitespace-pre max-[1360px]:pr-[3px] max-[1360px]:pl-[7px] max-[1360px]:text-sm",
    which: "max-[1360px]:hidden",
    part: "inline-block max-[1360px]:first-letter:uppercase",
  },
  card: {
    box: "grid grid-cols-[repeat(auto-fit,minmax(128px,1fr))] group-data-[phone]/held:col-span-full",
    asks: "col-span-full px-[6px] pt-[2px]",
    which: "",
    part: "",
  },
  thumb: {
    box: "grid grid-cols-[auto_1fr_1fr] items-center rounded-[14px]! p-[6px]! [&>:is(a,button)]:min-h-[54px]",
    asks: "pr-[3px] pl-[6px]",
    which: "hidden",
    part: "inline-block first-letter:uppercase",
  },
};

const nameOf = ({ words, about }: Answer) => (about === null ? words : `${words}, ${about}`);

/** A part of the setup that isn't the batch's, as one question with its two answers, numbered as
 * the keys that give them. */
export function Question({
  line,
  batchs,
  editor,
  pointed = 0,
  on = "foot",
  onAnswer,
}: {
  line: ReviewSetupLine;
  /** What the batch has for that part. */
  batchs: BatchReview["setup"][SetupPart];
  /** The full editor's address. */
  editor: string;
  /** How often something else was pressed that this has to be answered before. Each time more it
   * blinks. */
  pointed?: number;
  /** Where it stands. The keys answer it only in the foot. */
  on?: keyof typeof LAID;
  onAnswer: (answer: Answer) => void;
}) {
  const [before] = useState(pointed);
  const isPointedAt = pointed > before;
  const part = PART[line.part];
  const laid = LAID[on];
  const hasKeys = on === "foot";
  return (
    <div
      role="group"
      aria-label={`Which ${part}?`}
      className={`relative min-w-0 gap-[8px] rounded-[12px] bg-[color-mix(in_srgb,var(--color-warning)_22%,var(--color-neutral-100))] p-[4px] text-warning-ink ${laid.box}`}
    >
      {isPointedAt && (
        <span
          key={pointed}
          data-pointed-at
          className="pointer-events-none absolute inset-0 animate-point-at rounded-[12px] [box-shadow:0_0_0_4px_var(--color-warning)]"
        />
      )}
      <p role="status" className="sr-only">
        {isPointedAt && `Pick a ${part} first${hasKeys ? ", with 1 or 2" : ""}.`}
      </p>
      <p aria-hidden="true" className={`m-0 text-md font-bold ${laid.asks}`}>
        <span className={laid.which}>Which </span>
        <span className={laid.part}>{part}?</span>
      </p>
      {answersOf(line, batchs).map((answer, at) => {
        const inside = (
          <>
            <span className="min-w-0 flex-1">
              {/* Without a price under it, a long name has the second line. */}
              <b
                className={`text-md font-semibold text-text max-[1360px]:text-sm ${answer.about === null ? "line-clamp-2 whitespace-normal" : "block truncate"}`}
              >
                {answer.words}
              </b>
              {answer.about}
            </span>
            {hasKeys && (
              <Key className="min-w-[21px] bg-ink-8 px-[6px] py-[4px]">{String(at + 1)}</Key>
            )}
          </>
        );
        if (answer.does !== "editor")
          return (
            <button
              key={answer.does}
              type="button"
              aria-label={nameOf(answer)}
              title={
                answer.does === "batch" ? "The same as the batch" : "What this listing has now"
              }
              onClick={() => onAnswer(answer)}
              className={ANSWER}
            >
              {inside}
            </button>
          );
        const open = (event: MouseEvent) => {
          // Those open it beside the review.
          if (event.metaKey || event.ctrlKey || event.shiftKey) return;
          event.preventDefault();
          onAnswer(answer);
        };
        return (
          <Link key={answer.does} to={editor} state={OVER_REVIEW} onClick={open} className={ANSWER}>
            {inside}
          </Link>
        );
      })}
    </div>
  );
}
