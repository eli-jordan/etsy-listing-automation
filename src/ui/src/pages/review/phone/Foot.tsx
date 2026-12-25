import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import type { ReviewListing } from "../../../api/batches";
import type { useEditorLinks } from "../editorUrls";
import { LOOK, NEXT } from "../parts/buttons";
import { Failed } from "../parts/Note";
import { Question } from "../parts/Question";
import type { Button } from "../reviewRules";
import { useDecision } from "../useDecision";
import type { Reviewing } from "../useReview";
import { type Wording, writeIn } from "../useWords";
import { Brief } from "./Brief";
import { FOOT, MAIN } from "./look";
import { type Step, stepSays } from "./walk";

function MainButton({ button, onPress }: { button: Button; onPress: () => void }) {
  // It says Approve while the images are on their way.
  const does = button.does ?? "approve";
  return (
    <button
      type="button"
      data-main
      onClick={onPress}
      aria-disabled={button.does === null || undefined}
      className={`${MAIN} ${LOOK[does]}`}
    >
      {does === "approve" && <CheckIcon weight="bold" className="flex-none" aria-hidden="true" />}
      {button.words}
    </button>
  );
}

/** The foot of a listing on a phone, under the thumb: what brings up the images that haven't been
 * seen, and then the main button or the question in its place. */
export function Foot({
  at,
  listing,
  reviewing,
  editor,
  wording,
  covered,
  step,
  onDown,
  pointed,
  onGo,
}: {
  at: number;
  listing: ReviewListing;
  reviewing: Reviewing;
  editor: ReturnType<typeof useEditorLinks>;
  wording: Wording;
  covered: boolean;
  step: Step | null;
  /** Brings up what comes next on the page. */
  onDown: () => void;
  /** How often the seller was pointed at the question. */
  pointed: number;
  onGo: (row: string, act?: () => void) => void;
}) {
  const { review, refusals } = reviewing;
  const { applies, button, press, once, line, answer, goOn } = useDecision({
    at,
    listing,
    reviewing,
    editor,
    wording,
    covered,
    instead: step?.is ?? "",
    onWrite: (field) => {
      writeIn(field);
      document.activeElement?.scrollIntoView({ block: "center" });
    },
    onGo,
  });
  const here = refusals.filter(({ row }) => row === listing.row);
  const asks = step === null && line;
  return (
    <footer className={FOOT}>
      <Failed
        refusals={here.length > 0 ? here : refusals}
        at={listing}
        listings={review.listings}
        onGo={onGo}
      />
      {asks ? (
        <Question
          key={asks.part}
          on="thumb"
          line={asks}
          batchs={review.setup[asks.part]}
          editor={editor.full}
          pointed={pointed}
          onAnswer={answer}
        />
      ) : (
        <div className="flex gap-[8px]">
          <Brief
            applies={applies}
            listing={listing}
            reviewing={reviewing}
            isWriting={wording.cursor !== null}
            once={once}
            onGo={onGo}
            onSkip={() => goOn()}
          />
          {step ? (
            <button
              type="button"
              data-main
              onClick={() => once(onDown)}
              className={`${MAIN} ${NEXT}`}
            >
              {stepSays(step)}
              <ArrowDownIcon weight="bold" className="flex-none" aria-hidden="true" />
            </button>
          ) : (
            button && <MainButton button={button} onPress={press} />
          )}
        </div>
      )}
    </footer>
  );
}
