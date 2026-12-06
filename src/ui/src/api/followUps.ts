import { api, detailMessage } from "./client";
import type { components } from "./schema";

export type FollowUpRow = components["schemas"]["FollowUpRow"];
export type FollowUpStep = components["schemas"]["FollowUpStep"];
export type FollowUpReply = components["schemas"]["FollowUpReply"];
export type FollowUpEvent = components["schemas"]["FollowUpEvent"];
export type FollowUpMessages = components["schemas"]["FollowUpMessages"];
export type FollowUpKind = FollowUpRow["steps"][number]["kind"];
export type FollowUpGroup = FollowUpRow["group"];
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

/** A follow-up's template, written to its common-copy file. */
export async function saveFollowUpTemplate(
  kind: FollowUpKind,
  text: string,
  revision: string,
): Promise<FollowUpTemplate> {
  const { data, error } = await api.PUT("/api/follow-ups/messages/{kind}", {
    params: { path: { kind } },
    body: { text, revision },
  });
  if (error || !data)
    throw new FollowUpsApiError(detailMessage(error, "The message wasn't saved."));
  return data;
}
