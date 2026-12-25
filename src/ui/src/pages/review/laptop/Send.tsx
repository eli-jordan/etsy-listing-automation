import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import type { MouseEvent } from "react";
import { useParams } from "react-router-dom";
import { ErrorText } from "../../../components/ui/ErrorText";
import { BatchRunStatus } from "../../batchDeploy/BatchDeployReviewedButton";
import { AFTER } from "../useEnd";
import type { useSend } from "../useSend";
import { NEXT, WAITS } from "../parts/buttons";
import { BOX } from "./look";

/** The right of the last screen's foot: *Send* in the main button's corner, or the batch's deploy
 * there while it runs, with what there is to say before it. */
export function Send({ send }: { send: ReturnType<typeof useSend> }) {
  const { id = "" } = useParams();
  const { words, can, isNext, says, run, error, told, isMeant } = send;
  const guard = (event: MouseEvent) => {
    if (!isMeant()) event.stopPropagation();
  };
  const ready = isNext ? "btn-primary" : NEXT;
  // What it reads then is the reason, which has to be as easy to read as anything else.
  const look = send.isEmpty ? `${WAITS} opacity-100!` : ready;
  const line = told ? <b className="text-text">{told}</b> : run === null && says.join(" ");
  return (
    <>
      <div className="ml-auto min-w-0 text-right leading-[1.35] text-ink-muted">
        {error && <ErrorText>{error}</ErrorText>}
        <p role="status" className="m-0">
          {!error && line}
        </p>
      </div>
      <div {...{ [AFTER]: true }} onClickCapture={guard} className="flex flex-none">
        {run ? (
          <BatchRunStatus batchId={id} className={BOX} />
        ) : (
          <button
            type="button"
            disabled={!can}
            onClick={send.start}
            onKeyDown={send.onKeyDown}
            className={`btn ${BOX} gap-[9px] text-[16px] ${look}`}
          >
            {words}
            {!send.isEmpty && (
              <ArrowRightIcon weight="bold" className="flex-none" aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    </>
  );
}
