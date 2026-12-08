import type { ConnectionRow, ShopConnections } from "../../api/shop";

/** Interactions, *The Etsy sign-in warning*: the server says when the last two weeks start. */
export function signInEnding(
  row: ConnectionRow,
): row is ConnectionRow & { sign_in_ends_at: string; sign_in_ending_in_days: number } {
  return row.sign_in_ends_at !== null && row.sign_in_ending_in_days !== null;
}

/** The phone's Connected shops chip carries the warning dot while the warning shows. */
export function signInWarns(connections: ShopConnections | null): boolean {
  return connections !== null && signInEnding(connections.etsy);
}
