import { api, detailMessage } from "./client";
import type { components } from "./schema";

export type FollowUpRow = components["schemas"]["FollowUpRow"];
export type FollowUpStep = components["schemas"]["FollowUpStep"];
export type FollowUpReply = components["schemas"]["FollowUpReply"];
export type FollowUpMessages = components["schemas"]["FollowUpMessages"];
export type FollowUpPreview = components["schemas"]["MessagePreview"];
export type FollowUpKind = FollowUpRow["steps"][number]["kind"];
export type Reading = NonNullable<FollowUpReply["reading"]>;

export class FollowUpsApiError extends Error {}

/** The order's follow-ups; `null` when the app doesn't follow it up. */
export async function getFollowUp(receipt: number): Promise<FollowUpRow | null> {
  const { data, error, response } = await api.GET("/api/follow-ups/{receipt}", {
    params: { path: { receipt } },
  });
  if (response.status === 404) return null;
  if (error || !data)
    throw new FollowUpsApiError(detailMessage(error, "The follow-ups could not be loaded."));
  return data;
}

export async function getFollowUpMessages(): Promise<FollowUpMessages> {
  const { data, error } = await api.GET("/api/follow-ups/messages");
  if (error || !data)
    throw new FollowUpsApiError(detailMessage(error, "The messages could not be loaded."));
  return data;
}

/** `text` filled for a sample order, by the rule drafts use; refused (thrown) on a placeholder
 * no follow-up fills. */
export async function previewFollowUpMessage(text: string): Promise<FollowUpPreview> {
  const { data, error } = await api.POST("/api/follow-ups/messages/preview", { body: { text } });
  if (error || !data)
    throw new FollowUpsApiError(detailMessage(error, "Could not preview the message"));
  return data;
}

type KindAction =
  | "/api/follow-ups/{receipt}/sent"
  | "/api/follow-ups/{receipt}/skip"
  | "/api/follow-ups/{receipt}/unskip";

async function withKind(route: KindAction, receipt: number, kind: FollowUpKind, fallback: string) {
  const { data, error } = await api.POST(route, {
    params: { path: { receipt } },
    body: { kind },
  });
  if (error || !data) throw new FollowUpsApiError(detailMessage(error, fallback));
  return data;
}

export const markSent = (receipt: number, kind: FollowUpKind) =>
  withKind("/api/follow-ups/{receipt}/sent", receipt, kind, "It wasn't marked as sent.");

export const skipMessage = (receipt: number, kind: FollowUpKind) =>
  withKind("/api/follow-ups/{receipt}/skip", receipt, kind, "It wasn't skipped.");

export const unskipMessage = (receipt: number, kind: FollowUpKind) =>
  withKind("/api/follow-ups/{receipt}/unskip", receipt, kind, "The skip wasn't undone.");

export async function prepareReviewRequest(receipt: number): Promise<FollowUpRow> {
  const { data, error } = await api.POST("/api/follow-ups/{receipt}/prepare-review-request", {
    params: { path: { receipt } },
  });
  if (error || !data)
    throw new FollowUpsApiError(detailMessage(error, "The review request couldn't be prepared."));
  return data;
}

export async function readAs(receipt: number, reading: Reading): Promise<FollowUpRow> {
  const { data, error } = await api.POST("/api/follow-ups/{receipt}/reading", {
    params: { path: { receipt } },
    body: { reading },
  });
  if (error || !data)
    throw new FollowUpsApiError(detailMessage(error, "The reading wasn't saved."));
  return data;
}

export type FollowUpTemplate = FollowUpMessages["templates"][number];
export type FollowUpFile = FollowUpMessages["files"][number];

/** A follow-up file's text, its front matter kept. */
export async function saveFollowUpFile(
  ref: string,
  text: string,
  revision: string,
): Promise<FollowUpFile> {
  const { data, error } = await api.PUT("/api/follow-ups/files", {
    body: { ref, text, revision },
  });
  if (error || !data)
    throw new FollowUpsApiError(detailMessage(error, "The message wasn't saved."));
  return data;
}

/** A new common-copy file for the message, holding `text`. */
export async function createFollowUpFile(kind: FollowUpKind, text: string): Promise<FollowUpFile> {
  const { data, error } = await api.POST("/api/follow-ups/files", { body: { kind, text } });
  if (error || !data) throw new FollowUpsApiError(detailMessage(error, "The file wasn't made."));
  return data;
}
