// A background tab's job: send the message the seller approved in the app, in the buyer's
// conversation or, before there is one, from the order's drawer; then report how it went. Etsy
// rewrites the address while it opens a page, and each rewrite runs the content script's route
// again, so a job already running here is never started twice.
import type { Replies } from "../messages";
import { OUTBOX_PARAM, route } from "../etsy/page";
import { failed as fail, sendFromOrder, sendInConversation, sendShipBy, type SendOutcome } from "../etsy/send";
import { ask } from "../messages";
import { toFile } from "./useAssist";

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
  const reply = await ask({ type: "outboxJob" });
  if (!reply.ok) return report(fail(reply.error)); // such as a proof's image the app couldn't make
  if (reply.job) await report(await sendHere(reply.job));
}

async function report(outcome: SendOutcome): Promise<void> {
  sessionStorage.removeItem(OUTBOX_PARAM);
  const r = route(new URL(location.href));
  await ask({ type: "outboxDone", outcome, conversation: r.page === "conversation" ? r.conversationId : null });
}

type Job = NonNullable<Extract<Replies["outboxJob"], { ok: true }>["job"]>;

async function sendHere({ send, files, until }: Job): Promise<SendOutcome> {
  const { receipt, text } = send;
  if (send.kind === "ship-by-extended") {
    if (!send.ship_by_to) return fail("The app sent no ship-by date.");
    return sendShipBy(document, { receipt, to: send.ship_by_to, note: text || null }, { until });
  }
  const r = route(new URL(location.href));
  const attached = { receipt, text, files: files.map(toFile) };
  if (r.page === "conversation") return sendInConversation(document, { ...attached, since: new Date(send.since * 1000) }, { until });
  if (r.page !== "order" || r.receipt !== receipt) return fail("Etsy opened a page the extension doesn't send from.");
  return sendFromOrder(document, attached, { until });
}
