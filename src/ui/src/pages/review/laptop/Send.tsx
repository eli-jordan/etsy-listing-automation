import { ErrorText } from "../../../components/ui/ErrorText";
import { SendButton, SendSays } from "../parts/SendButton";
import type { useSend } from "../useSend";
import { BOX } from "./look";

/** The right of the last screen's foot: *Send* in the main button's corner, or the batch's deploy
 * there while it runs, with what there is to say before it. */
export function Send({ send }: { send: ReturnType<typeof useSend> }) {
  return (
    <>
      <div className="ml-auto min-w-0 text-right leading-[1.35] text-ink-muted">
        {send.error && <ErrorText>{send.error}</ErrorText>}
        <p role="status" className="m-0">
          <SendSays send={send} />
        </p>
      </div>
      <SendButton send={send} box={BOX} className="btn gap-[9px] text-[16px]" />
    </>
  );
}
