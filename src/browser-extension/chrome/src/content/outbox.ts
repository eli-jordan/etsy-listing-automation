// A background tab's job: send the message the seller approved in the app, from the page the
// worker chose for it, then report how it went. Etsy rewrites the address while it opens a
// page, and each rewrite runs the content script's route again, so a job already running here
// is never started twice; a reload runs it again, and the send run then presses nothing.
import { OUTBOX_PARAM, route } from "../etsy/page";
import { failed, runSend, type SendOutcome } from "../etsy/send";
import { conversationOfOrder, sendPage, type PageOptions } from "../etsy/send-pages";
import { ask } from "../messages";
import { toFile } from "./useAssist";

/** How fast the run waits on Etsy's page; Etsy's own pace unless a test speeds it up. `go`
 * opens a conversation in this tab. */
export type JobTiming = PageOptions & { readBackMs?: number; settleMs?: number; go?: (path: string) => void };

let running = false;

/** Runs the tab's job on this page; nothing when the worker has none for this tab, or the job
 * is already running here. */
export async function runOutboxJob(timing: JobTiming = {}): Promise<void> {
  if (running) return;
  running = true;
  try {
    await runJob(timing);
  } finally {
    running = false;
  }
}

async function runJob(timing: JobTiming): Promise<void> {
  const reply = await ask({ type: "outboxJob" });
  if (!reply.ok) return report(failed(reply.error)); // such as a proof's image the app couldn't make
  if (!reply.job) return;
  const { send, claim, pressed, until, files } = reply.job;
  // A send planned for the order's drawer goes from the buyer's conversation once the drawer
  // shows one, so this page is the one that sends: the job runs again there.
  const onConversation = route(new URL(location.href)).page === "conversation";
  const from = onConversation ? "conversation" : reply.job.from;
  if (from === "drawer" && !pressed) {
    const conversation = await conversationOfOrder(document, send.receipt, timing);
    if (conversation) return (timing.go ?? open)(`/messages/${conversation}#${OUTBOX_PARAM}=${send.receipt}`);
  }
  const page = sendPage(document, { from, send, files: files.map(toFile) }, timing);
  const recordPress = () => ask({ type: "outboxPressing", claim }).then((noted) => noted.ok, () => false);
  await report(await runSend(document, page, { ...timing, pressedBefore: pressed, recordPress, until }));
}

const open = (path: string) => location.assign(path);

async function report(outcome: SendOutcome): Promise<void> {
  sessionStorage.removeItem(OUTBOX_PARAM);
  const r = route(new URL(location.href));
  await ask({ type: "outboxDone", outcome, conversation: r.page === "conversation" ? r.conversationId : null });
}
