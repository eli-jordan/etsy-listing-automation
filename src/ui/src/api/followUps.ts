import { api, detailMessage } from "./client";
import type { components } from "./schema";

export type FollowUpList = components["schemas"]["FollowUpList"];
export type FollowUpRow = components["schemas"]["FollowUpRow"];
export type FollowUpStep = components["schemas"]["FollowUpStep"];
export type FollowUpReply = components["schemas"]["FollowUpReply"];
export type FollowUpMessages = components["schemas"]["FollowUpMessages"];
export type FollowUpKind = FollowUpRow["steps"][number]["kind"];
export type FollowUpGroup = FollowUpRow["group"];
export type Reading = NonNullable<FollowUpReply["reading"]>;

export class FollowUpsApiError extends Error {}

export async function listFollowUps(): Promise<FollowUpList> {
  const { data, error } = await api.GET("/api/follow-ups");
  if (error || !data)
    throw new FollowUpsApiError(detailMessage(error, "The follow-ups could not be loaded."));
  return data;
}

/** **Check now**: read Etsy and Printify now, then the list. */
export async function checkFollowUps(): Promise<FollowUpList> {
  const { data, error } = await api.POST("/api/follow-ups/sync");
  if (error || !data)
    throw new FollowUpsApiError(detailMessage(error, "The check with Etsy didn't finish."));
  return data;
}

export async function getFollowUpMessages(): Promise<FollowUpMessages> {
  const { data, error } = await api.GET("/api/follow-ups/messages");
  if (error || !data)
    throw new FollowUpsApiError(detailMessage(error, "The messages could not be loaded."));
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

export async function readAs(receipt: number, reading: Reading): Promise<FollowUpList> {
  const { data, error } = await api.POST("/api/follow-ups/{receipt}/reading", {
    params: { path: { receipt } },
    body: { reading },
  });
  if (error || !data)
    throw new FollowUpsApiError(detailMessage(error, "The reading wasn't saved."));
  return data;
}

export async function markHandled(receipt: number): Promise<FollowUpList> {
  const { data, error } = await api.POST("/api/follow-ups/{receipt}/handled", {
    params: { path: { receipt } },
  });
  if (error || !data)
    throw new FollowUpsApiError(detailMessage(error, "It wasn't marked handled."));
  return data;
}
