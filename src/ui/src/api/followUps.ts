import { client, dataOf, type Widened, withTuples } from "./client";
import type { OrderPage } from "./orders";
import type { components } from "./schema";

export type FollowUpRow = components["schemas"]["FollowUpRow"];
export type FollowUpStep = components["schemas"]["FollowUpStep"];
export type FollowUpReply = components["schemas"]["FollowUpReply"];
export type FollowUpMessages = components["schemas"]["FollowUpMessages"];
export type FollowUpPreview = components["schemas"]["MessagePreview"];
export type FollowUpKind = FollowUpRow["steps"][number]["kind"];
export type Reading = NonNullable<FollowUpReply["reading"]>;

export function getFollowUpMessages(): Promise<FollowUpMessages> {
  return dataOf(client.GET("/api/follow-ups/messages"));
}

/** `text` filled for a sample order, by the rule drafts use; refused (thrown) on a placeholder
 * no follow-up fills. */
export function previewFollowUpMessage(text: string): Promise<FollowUpPreview> {
  return dataOf(client.POST("/api/follow-ups/messages/preview", { body: { text } }));
}

/** The follow-up actions answer with the order page (ADR-0074). */
const page = async (call: Promise<{ data?: Widened<OrderPage> }>) =>
  withTuples<OrderPage>(await dataOf(call));

const order = (receipt: number) => ({ params: { path: { receipt } } });

type KindAction =
  | "/api/follow-ups/{receipt}/sent"
  | "/api/follow-ups/{receipt}/skip"
  | "/api/follow-ups/{receipt}/unskip";

const withKind = (route: KindAction) => (receipt: number, kind: FollowUpKind) =>
  page(client.POST(route, { ...order(receipt), body: { kind } }));

export const markSent = withKind("/api/follow-ups/{receipt}/sent");
export const skipMessage = withKind("/api/follow-ups/{receipt}/skip");
export const unskipMessage = withKind("/api/follow-ups/{receipt}/unskip");

export function prepareReviewRequest(receipt: number): Promise<OrderPage> {
  return page(client.POST("/api/follow-ups/{receipt}/prepare-review-request", order(receipt)));
}

export function readAs(receipt: number, reading: Reading): Promise<OrderPage> {
  return page(
    client.POST("/api/follow-ups/{receipt}/reading", { ...order(receipt), body: { reading } }),
  );
}

export type FollowUpTemplate = FollowUpMessages["templates"][number];
