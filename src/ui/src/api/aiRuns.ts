import { client, dataOf, dataOrNull } from "./client";
import { type EventStreamHandle, type EventStreamOptions, openEventStream } from "./sse";
import type { AiRunEvent, AiRunSummary } from "../types";

/** Starts an AI run for a saved listing. A refusal throws the server's reason; when a run already
 * holds the listing, the `ApiError` names it (`activeRun`). */
export function startAiRun(listing: string, draftBrief: boolean): Promise<AiRunSummary> {
  return dataOf(client.POST("/api/ai/runs", { body: { listing, draft_brief: draftBrief } }));
}

/** The listing's running or most recent run, or `null` when it has none (a 404). */
export function findAiRun(listing: string): Promise<AiRunSummary | null> {
  return dataOrNull(client.GET("/api/ai/runs", { params: { query: { listing } } }));
}

export type AiRunStreamOptions = Omit<EventStreamOptions<AiRunEvent>, "lastEventId">;

export function openAiRunStream(id: string, options: AiRunStreamOptions): EventStreamHandle {
  return openEventStream(`/api/ai/runs/${encodeURIComponent(id)}/events`, options);
}
