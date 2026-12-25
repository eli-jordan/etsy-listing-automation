import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import type { ReviewListing } from "../../../api/batches";
import type { useEditorLinks } from "../editorUrls";
import { LOOK } from "../parts/buttons";
import { Key } from "../parts/Key";
import { Note } from "../parts/Note";
import { Question } from "../parts/Question";
import { answersOf, type Button } from "../reviewRules";
import { useDecision } from "../useDecision";
import { useKeys } from "../useKeys";
import type { Reviewing } from "../useReview";
import { type Wording, writeIn } from "../useWords";
import { BOX } from "./look";

function MainButton({ button, onPress }: { button: Button; onPress: () => void }) {
  // It says Approve while the images are on their way.
  const does = button.does ?? "approve";
  const approves = does === "approve";
  return (
    <button
      type="button"
      onClick={onPress}
      aria-disabled={button.does === null || undefined}
      className={`btn ${BOX} gap-[9px] text-[16px] whitespace-nowrap ${LOOK[does]}`}
    >
      {approves && <CheckIcon weight="bold" className="flex-none" aria-hidden="true" />}
      {button.words}
      {does !== "write" && (
        <Key
          className={`min-w-[21px] px-[6px] py-[4px] ${approves ? "bg-[rgb(255_255_255/20%)]" : "bg-ink-8"}`}
        >
          ↵
        </Key>
      )}
    </button>
  );
}

/** The right of the page's foot: the main button or the question in its place, and what there is to
 * say beside it. */
export function Decision({
  at,
  listing,
  reviewing,
  editor,
  wording,
  covered,
  pointed,
  onPoint,
  onGo,
}: {
  at: number;
  listing: ReviewListing;
  reviewing: Reviewing;
  editor: ReturnType<typeof useEditorLinks>;
  wording: Wording;
  covered: boolean;
  /** How often the seller was pointed at the question. */
  pointed: number;
  onPoint: () => void;
  onGo: (row: string, act?: () => void) => void;
}) {
  const { review } = reviewing;
  const { applies, button, press, once, line, answer, goOn } = useDecision({
    at,
    listing,
    reviewing,
    editor,
    wording,
    covered,
    onWrite: writeIn,
    onGo,
  });
  const [first, second] = line ? answersOf(line, review.setup[line.part]) : [];
  const keys = {
    Enter: line ? onPoint : press,
    ...(first && { "1": () => answer(first) }),
    ...(second && { "2": () => answer(second) }),
  };
  useKeys(covered ? {} : keys);
  return (
    <div className="relative ml-auto flex min-w-0 items-center gap-[18px] max-[1360px]:gap-[12px]">
      <Note
        applies={applies}
        listing={listing}
        reviewing={reviewing}
        isWriting={wording.cursor !== null}
        once={once}
        onGo={onGo}
        onSkip={() => goOn()}
      />
      {line && (
        <Question
          key={line.part}
          line={line}
          batchs={review.setup[line.part]}
          editor={editor.full}
          pointed={pointed}
          onAnswer={answer}
        />
      )}
      {button && <MainButton button={button} onPress={press} />}
    </div>
  );
}
