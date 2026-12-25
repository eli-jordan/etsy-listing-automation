import type { ReactNode } from "react";
import { ErrorText } from "../../../components/ui/ErrorText";
import { SendButton, SendSays } from "../parts/SendButton";
import type { useSend } from "../useSend";
import { FOOT, MAIN } from "./look";

/** The foot of the last screen on a phone: *Send* where the main button was, or the batch's deploy
 * there while it runs, under what there is to say before it. */
export function PhoneSend({
  send,
  children,
}: {
  send: ReturnType<typeof useSend>;
  /** Over it, what was done last. */
  children: ReactNode;
}) {
  return (
    <footer className={FOOT}>
      {children}
      {send.error && <ErrorText className="text-center">{send.error}</ErrorText>}
      <p
        role="status"
        className="m-0 text-center text-sm leading-[1.35] text-ink-muted empty:hidden"
      >
        <SendSays send={send} />
      </p>
      <SendButton send={send} box={MAIN} />
    </footer>
  );
}
