import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import type { MouseEvent } from "react";
import { useParams } from "react-router-dom";
import { BatchRunStatus } from "../../batchDeploy/BatchDeployReviewedButton";
import { AFTER } from "../useEnd";
import type { useSend } from "../useSend";
import { NEXT, WAITS } from "./buttons";

type Sending = ReturnType<typeof useSend>;

/** What there is to say before the batch is sent. */
export function SendSays({ send: { told, run, error, says } }: { send: Sending }) {
  if (error) return null;
  if (told) return <b className="text-text">{told}</b>;
  return run === null && says.join(" ");
}

/** *Send*, or the batch's deploy in its place while it runs. */
export function SendButton({
  send,
  box,
  className = "",
}: {
  send: Sending;
  /** The place both of them have. */
  box: string;
  /** Of the button alone. */
  className?: string;
}) {
  const { id = "" } = useParams();
  const { words, can, isNext, isEmpty, run, isMeant } = send;
  const guard = (event: MouseEvent) => {
    if (!isMeant()) event.stopPropagation();
  };
  const ready = isNext ? "btn-primary" : NEXT;
  // What it reads then is the reason, which has to be as easy to read as anything else.
  const look = isEmpty ? `${WAITS} opacity-100!` : ready;
  return (
    <div {...{ [AFTER]: true }} onClickCapture={guard} className="flex flex-none">
      {run ? (
        <BatchRunStatus batchId={id} className={box} />
      ) : (
        <button
          type="button"
          data-main
          disabled={!can}
          onClick={send.start}
          onKeyDown={send.onKeyDown}
          className={`${box} ${className} ${look}`}
        >
          {words}
          {!isEmpty && <ArrowRightIcon weight="bold" className="flex-none" aria-hidden="true" />}
        </button>
      )}
    </div>
  );
}
