// A background tab's job: send the message the seller approved in the app (ADR-0079), then
// report how it went. The service worker keeps the job, so a page that moves on (Message buyer
// opening the first conversation) picks it up again.
import type { OutboxSend } from "../api";
import { OUTBOX_PARAM, route, waitFor } from "../etsy/page";
import { sendInConversation, sendShipBy, startConversation, type SendOutcome } from "../etsy/send";
import { ask } from "../messages";
import { toFile, type Files } from "./useAssist";

const fail = (error: string): SendOutcome => ({ ok: false, error, maybeSent: false });

/** Runs the tab's job on this page; nothing when the worker has none for this tab. */
export async function runOutboxJob(): Promise<void> {
  const reply = await ask({ type: "outboxJob" });
  if (!reply.ok || !reply.job) return;
  const outcome = await sendHere(reply.job.send, reply.job.files);
  if (outcome === null) return; // the page moved on, and the job goes with it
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
 * carries on there. */
async function startFromOrder(receipt: number): Promise<SendOutcome | null> {
  const from = location.pathname;
  if (!(await waitFor(() => startConversation(document, receipt), { timeoutMs: 20_000 }))) {
    return fail("The order on Etsy had no Message buyer, so nothing was sent.");
  }
  const moved = await waitFor(() => location.pathname !== from, { timeoutMs: 15_000 });
  return moved ? null : fail("Message buyer didn't open a conversation, so nothing was sent.");
}
