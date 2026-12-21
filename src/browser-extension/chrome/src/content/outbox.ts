// A background tab's job: send the message the seller approved in the app, then report how it
// went. Etsy rewrites the address while it opens a page, and each rewrite runs the content
// script's route again, so a job already running here is never started twice.
import type { OutboxSend } from "../api";
import { OUTBOX_PARAM, route, waitFor } from "../etsy/page";
import { failed as fail, sendInConversation, sendShipBy, startConversation, type SendOutcome } from "../etsy/send";
import { ask } from "../messages";
import { toFile, type Files } from "./useAssist";

/** The order page, then the conversation its Message buyer opens. */
const PAGES = 2;
let running = false;

/** Runs the tab's job on this page; nothing when the worker has none for this tab, or the job
 * is already running here. */
export async function runOutboxJob(): Promise<void> {
  if (running) return;
  running = true;
  try {
    await runJob();
  } finally {
    running = false;
  }
}

async function runJob(): Promise<void> {
  for (let page = 0; page < PAGES; page++) {
    const reply = await ask({ type: "outboxJob" });
    if (!reply.ok || !reply.job) return;
    const outcome = await sendHere(reply.job.send, reply.job.files);
    if (outcome !== null) {
      await report(outcome);
      return;
    }
  }
}

async function report(outcome: SendOutcome): Promise<void> {
  sessionStorage.removeItem(OUTBOX_PARAM);
  const r = route(new URL(location.href));
  await ask({ type: "outboxDone", outcome, conversation: r.page === "conversation" ? r.conversationId : null });
}

async function sendHere(send: OutboxSend, files: Files): Promise<SendOutcome | null> {
  const { receipt, text } = send;
  if (send.kind === "ship-by-extended") {
    if (!send.ship_by_to) return fail("The app sent no ship-by date.");
    return sendShipBy(document, { receipt, to: send.ship_by_to, note: text || null });
  }
  const r = route(new URL(location.href));
  if (r.page === "conversation") return sendInConversation(document, { receipt, text, files: files.map(toFile) });
  if (r.page !== "order" || r.receipt !== receipt) return fail("Etsy opened a page the extension doesn't send from.");
  return startFromOrder(receipt);
}

/** The buyer has no conversation yet: the order's own *Message buyer* opens one, and the job
 * carries on there, on this page or the one Etsy loads. */
async function startFromOrder(receipt: number): Promise<SendOutcome | null> {
  const from = location.pathname;
  if (!(await waitFor(() => startConversation(document, receipt), { timeoutMs: 20_000 }))) {
    return fail("The order on Etsy had no Message buyer, so nothing was sent.");
  }
  const moved = await waitFor(() => location.pathname !== from, { timeoutMs: 15_000 });
  return moved ? null : fail("Message buyer didn't open a conversation, so nothing was sent.");
}
